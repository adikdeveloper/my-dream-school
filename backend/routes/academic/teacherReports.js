const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Class = require('../../models/academic/Class');
const Grade = require('../../models/academic/Grade');
const TeacherMonthlyReport = require('../../models/academic/TeacherMonthlyReport');
const Schedule = require('../../models/scheduling/Schedule');
const Holiday = require('../../models/scheduling/Holiday');
const LessonSubstitution = require('../../models/scheduling/LessonSubstitution');
const TeacherLesson = require('../../models/scheduling/TeacherLesson');
const { auth, authorize } = require('../../middleware/auth');
const logger = require('../../utils/logger');
const { getTeacherJournalScope } = require('../../services/teacherAccessResolver');
const { dailyFilter, rosterForClass, schoolNow, dayKey, timeToMinutes } = require('../../services/dailyGrading');

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86400000;

const pad2 = (n) => String(n).padStart(2, '0');
const isValidId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);

const dateKeyUTC = (date) => new Date(date).toISOString().slice(0, 10);
const dateRangeUTC = (dateKey) => {
  const start = new Date(`${dateKey}T00:00:00.000Z`);
  return { $gte: start, $lt: new Date(start.getTime() + DAY_MS) };
};
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const makeDateKey = (year, month, day) => `${year}-${pad2(month)}-${pad2(day)}`;
const cleanText = (value, max) => String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
const cleanLine = (value, max) => cleanText(value, max).replace(/\s+/g, ' ');

const idOf = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value._id) return String(value._id);
  return String(value);
};

const subjectIdOf = (subject) => {
  if (!subject) return '';
  if (typeof subject === 'string') return subject;
  return subject._id ? String(subject._id) : String(subject);
};

const getClassLabel = (cls) => {
  if (cls?.name) return cls.name;
  return [cls?.grade, cls?.section]
    .filter((value) => value !== undefined && value !== null && value !== '')
    .join('-') || 'Sinf';
};

const compareLessons = (a, b) => {
  const dateCompare = String(a.date || '').localeCompare(String(b.date || ''));
  if (dateCompare !== 0) return dateCompare;
  const aMinutes = timeToMinutes(a.startTime);
  const bMinutes = timeToMinutes(b.startTime);
  const timeCompare = (aMinutes ?? 0) - (bMinutes ?? 0);
  if (timeCompare !== 0) return timeCompare;
  return String(a.subjectName || '').localeCompare(String(b.subjectName || ''), 'uz');
};

// O'qituvchi haqiqatan dars o'tadigan sinflar (fanlari bilan)
async function getTeacherReportScope(teacherId) {
  const scope = await getTeacherJournalScope(teacherId);
  return scope.filter((item) => (item.subjects || []).length > 0);
}

function collectHolidayDates(holidays, schedules, monthStartKey, monthEndKey) {
  const result = new Set();
  const addRange = (startKey, endKey) => {
    const start = startKey < monthStartKey ? monthStartKey : startKey;
    const end = endKey > monthEndKey ? monthEndKey : endKey;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) return;
    let cursor = new Date(`${start}T00:00:00.000Z`).getTime();
    const stop = new Date(`${end}T00:00:00.000Z`).getTime();
    let guard = 0;
    while (cursor <= stop && guard < 62) {
      result.add(new Date(cursor).toISOString().slice(0, 10));
      cursor += DAY_MS;
      guard += 1;
    }
  };

  for (const holiday of holidays || []) {
    if (!holiday?.date) continue;
    const startKey = dayKey(holiday.date);
    const endKey = dayKey(holiday.endDate || holiday.date);
    addRange(startKey, endKey);
  }

  for (const schedule of schedules || []) {
    for (const holiday of schedule.holidays || []) {
      if (!holiday?.date) continue;
      const key = dayKey(holiday.date);
      addRange(key, key);
    }
  }

  return result;
}

async function buildReportData({ teacher, classDoc, classScope, year, month }) {
  const teacherId = String(teacher._id);
  const classId = classDoc._id;

  const monthStartKey = makeDateKey(year, month, 1);
  const monthEndKey = makeDateKey(year, month, daysInMonth(year, month));
  const monthStartUTC = new Date(`${monthStartKey}T00:00:00.000Z`);
  const monthEndExclusiveUTC = new Date(Date.UTC(year, month, 1));
  const todayKey = schoolNow().today;
  const effectiveEndKey = monthEndKey < todayKey ? monthEndKey : todayKey;

  const [rawRoster, schedules, allHolidays, substitutions, teacherLessons] = await Promise.all([
    rosterForClass(classDoc),
    Schedule.find({
      classId,
      isActive: true,
      startDate: { $lt: monthEndExclusiveUTC },
      endDate: { $gte: monthStartUTC }
    })
      .sort({ startDate: -1 })
      .populate('schedule.periods.subject', 'name code')
      .populate('schedule.periods.teacher', 'firstName lastName')
      .lean(),
    Holiday.find({
      isActive: true,
      date: { $lt: monthEndExclusiveUTC }
    }).select('date endDate').lean(),
    LessonSubstitution.find({
      classId,
      date: { $gte: monthStartUTC, $lt: monthEndExclusiveUTC },
      status: { $ne: 'rejected' }
    }).lean(),
    TeacherLesson.find({ teacher: teacherId, classId })
      .populate('subject', 'name')
      .lean()
  ]);

  const roster = rawRoster
    .slice()
    .sort((a, b) => `${a.lastName || ''} ${a.firstName || ''}`.localeCompare(`${b.lastName || ''} ${b.firstName || ''}`, 'uz'));

  const holidayDates = collectHolidayDates(allHolidays, schedules, monthStartKey, monthEndKey);

  const subByDatePeriod = new Map();
  for (const sub of substitutions) {
    subByDatePeriod.set(`${dayKey(sub.date)}|${sub.periodIndex}`, sub);
  }

  const subjectNames = new Map();
  for (const item of classScope.subjects || []) {
    if (item._id) subjectNames.set(String(item._id), item.name || '');
  }
  for (const schedule of schedules) {
    for (const day of schedule.schedule || []) {
      for (const period of day.periods || []) {
        const id = subjectIdOf(period.subject);
        if (id && period.subject?.name) subjectNames.set(id, period.subject.name);
      }
    }
  }
  for (const lesson of teacherLessons) {
    const id = subjectIdOf(lesson.subject);
    if (id && lesson.subject?.name) subjectNames.set(id, lesson.subject.name);
  }

  const computed = new Map();
  const addLesson = (lesson) => {
    if (!lesson || !lesson.key) return;
    if (!computed.has(lesson.key)) computed.set(lesson.key, lesson);
  };

  if (monthStartKey <= effectiveEndKey) {
    const startTs = new Date(`${monthStartKey}T00:00:00.000Z`).getTime();
    const endTs = new Date(`${effectiveEndKey}T00:00:00.000Z`).getTime();

    for (let ts = startTs; ts <= endTs; ts += DAY_MS) {
      const dateKey = new Date(ts).toISOString().slice(0, 10);
      if (holidayDates.has(dateKey)) continue;

      const dayName = WEEKDAYS[new Date(ts).getUTCDay()];
      const range = dateRangeUTC(dateKey);
      const schedule = schedules.find((item) => (
        new Date(item.startDate).getTime() < range.$lt.getTime() &&
        new Date(item.endDate).getTime() >= range.$gte.getTime()
      ));

      if (schedule) {
        const daySchedule = (schedule.schedule || []).find((item) => item.day === dayName);
        if (!daySchedule) continue;

        (daySchedule.periods || []).forEach((period, index) => {
          const sub = subByDatePeriod.get(`${dateKey}|${index}`);
          const originalTeacherId = idOf(period.teacher);
          const substituteId = sub ? String(sub.substituteTeacher) : '';
          const effectiveTeacherId = sub ? substituteId : originalTeacherId;
          if (effectiveTeacherId !== teacherId) return;

          const subject = subjectIdOf(period.subject) ? period.subject : (sub?.subject || null);
          const subjectId = subjectIdOf(subject);
          const subjectName = subjectId
            ? (subject?.name || subjectNames.get(subjectId) || '')
            : '';
          const startTime = period.startTime || sub?.startTime || '';
          const endTime = period.endTime || sub?.endTime || '';

          addLesson({
            key: `${dateKey}|${startTime}|${subjectId || subjectName || index}`,
            date: dateKey,
            weekday: dayName,
            periodIndex: index,
            startTime,
            endTime,
            subjectId: subjectId || null,
            subjectName,
            topic: period.topic || '',
            isSubstitution: Boolean(sub && substituteId === teacherId && originalTeacherId !== teacherId)
          });
        });
        continue;
      }

      // Rasmiy jadval hali yaratilmagan bo'lsa — o'qituvchining shaxsiy
      // haftalik dars ro'yxatidan (TeacherLesson) foydalanamiz.
      const personalLessons = teacherLessons
        .filter((item) => item.day === dayName)
        .slice()
        .sort((a, b) => (timeToMinutes(a.startTime) ?? 0) - (timeToMinutes(b.startTime) ?? 0));
      personalLessons.forEach((item, index) => {
        const subjectId = subjectIdOf(item.subject);
        const subjectName = item.subject?.name || subjectNames.get(subjectId) || '';
        const startTime = item.startTime || '';
        addLesson({
          key: `${dateKey}|${startTime}|${subjectId || subjectName || index}`,
          date: dateKey,
          weekday: dayName,
          periodIndex: index,
          startTime,
          endTime: item.endTime || '',
          subjectId: subjectId || null,
          subjectName,
          topic: '',
          isSubstitution: false
        });
      });
    }
  }

  // O'qituvchi o'rinbosar bo'lgan darslar (jadvalda topilmagan holatlar ham)
  for (const sub of substitutions) {
    if (String(sub.substituteTeacher) !== teacherId) continue;
    const dateKey = dayKey(sub.date);
    if (dateKey < monthStartKey || dateKey > effectiveEndKey) continue;
    if (holidayDates.has(dateKey)) continue;

    const subjectId = subjectIdOf(sub.subject);
    const startTime = sub.startTime || '';
    const alreadyAdded = [...computed.values()].some((item) => (
      item.date === dateKey &&
      item.startTime === startTime &&
      String(item.subjectId || '') === subjectId
    ));
    if (alreadyAdded) continue;

    addLesson({
      key: `${dateKey}|${startTime}|${subjectId || sub.periodIndex}`,
      date: dateKey,
      weekday: WEEKDAYS[new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()],
      periodIndex: sub.periodIndex ?? 0,
      startTime,
      endTime: sub.endTime || '',
      subjectId: subjectId || null,
      subjectName: subjectNames.get(subjectId) || '',
      topic: '',
      isSubstitution: true
    });
  }

  const computedLessons = [...computed.values()].sort(compareLessons);

  // Saqlangan hisobot bilan birlashtiramiz: mavzular va natijalar yo'qolmaydi
  const saved = await TeacherMonthlyReport.findOne({
    teacher: teacher._id,
    classId,
    year,
    month
  }).lean();

  const savedLessonByKey = new Map((saved?.lessons || []).map((item) => [item.key, item]));
  const mergedLessons = computedLessons.map((lesson) => {
    const old = savedLessonByKey.get(lesson.key);
    return {
      ...lesson,
      topic: old && typeof old.topic === 'string' ? old.topic : lesson.topic
    };
  });
  const computedKeys = new Set(computedLessons.map((item) => item.key));
  for (const old of saved?.lessons || []) {
    if (computedKeys.has(old.key)) continue;
    mergedLessons.push({
      key: old.key,
      date: old.date,
      weekday: old.weekday || '',
      periodIndex: old.periodIndex ?? 0,
      startTime: old.startTime || '',
      endTime: old.endTime || '',
      subjectId: old.subjectId ? String(old.subjectId) : null,
      subjectName: old.subjectName || '',
      topic: old.topic || '',
      isSubstitution: Boolean(old.isSubstitution)
    });
  }
  mergedLessons.sort(compareLessons);

  // Mavjud kunlik baholarni jadvalga oldindan to'ldiramiz (agar saqlangan qiymat bo'lmasa)
  const subjectIds = [...new Set(mergedLessons.map((item) => item.subjectId).filter(Boolean))];
  const grades = subjectIds.length
    ? await Grade.find({
      class: classId,
      subject: { $in: subjectIds },
      date: { $gte: monthStartUTC, $lt: monthEndExclusiveUTC },
      ...dailyFilter
    })
      .sort({ updatedAt: -1, _id: -1 })
      .select('student subject date score')
      .lean()
    : [];

  const gradeByKey = new Map();
  for (const grade of grades) {
    if (grade.score === undefined || grade.score === null) continue;
    const key = `${dayKey(grade.date)}|${String(grade.subject)}|${String(grade.student)}`;
    if (!gradeByKey.has(key)) gradeByKey.set(key, String(grade.score));
  }

  const savedStudents = new Map((saved?.students || []).map((item) => [String(item.student), item]));
  const students = [];
  const rosterIds = new Set();

  const buildResults = (studentKey, savedStudent) => {
    const savedMap = new Map((savedStudent?.results || []).map((item) => [item.lessonKey, item.value ?? '']));
    const results = {};
    for (const lesson of mergedLessons) {
      if (savedMap.has(lesson.key)) {
        results[lesson.key] = savedMap.get(lesson.key);
      } else if (lesson.subjectId) {
        const gradeKey = `${lesson.date}|${String(lesson.subjectId)}|${studentKey}`;
        results[lesson.key] = gradeByKey.get(gradeKey) || '';
      } else {
        results[lesson.key] = '';
      }
    }
    return results;
  };

  const buildStudentSummary = (savedStudent) => ({
    learned: savedStudent?.summary?.learned || '',
    struggling: savedStudent?.summary?.struggling || '',
    correcting: savedStudent?.summary?.correcting || ''
  });

  for (const student of roster) {
    const studentKey = String(student._id);
    rosterIds.add(studentKey);
    const savedStudent = savedStudents.get(studentKey);
    students.push({
      student: studentKey,
      firstName: student.firstName || '',
      lastName: student.lastName || '',
      studentId: student.studentId || '',
      results: buildResults(studentKey, savedStudent),
      monthlyResult: savedStudent?.monthlyResult || '',
      summary: buildStudentSummary(savedStudent)
    });
  }

  // Saqlangan, lekin hozir sinf ro'yxatida yo'q o'quvchilar ham yo'qolmasin
  for (const old of saved?.students || []) {
    const oldId = String(old.student);
    if (rosterIds.has(oldId)) continue;
    students.push({
      student: oldId,
      firstName: old.firstName || '',
      lastName: old.lastName || '',
      studentId: old.studentId || '',
      results: buildResults(oldId, old),
      monthlyResult: old.monthlyResult || '',
      summary: buildStudentSummary(old)
    });
  }

  return {
    class: {
      _id: classId,
      name: getClassLabel(classDoc),
      grade: classDoc.grade,
      section: classDoc.section
    },
    subjects: (classScope.subjects || []).map((subject) => ({
      _id: subject._id,
      name: subject.name || ''
    })),
    teacherName: [teacher.firstName, teacher.lastName].filter(Boolean).join(' '),
    year,
    month,
    today: todayKey,
    lessons: mergedLessons,
    students,
    summary: {
      learned: saved?.summary?.learned || '',
      struggling: saved?.summary?.struggling || '',
      correcting: saved?.summary?.correcting || ''
    },
    saved: Boolean(saved),
    updatedAt: saved?.updatedAt || null,
    submittedAt: saved?.submittedAt || null,
    status: saved?.status || 'draft'
  };
}

// @route   GET /api/teacher-reports/classes
// @desc    O'qituvchi dars o'tadigan sinflar ro'yxati
// @access  Private/Teacher
router.get('/classes', auth, authorize('teacher'), async (req, res) => {
  try {
    const scope = await getTeacherReportScope(req.user._id);
    const classes = scope
      .map((item) => ({
        _id: item._id,
        name: getClassLabel(item),
        grade: item.grade,
        section: item.section,
        subjects: (item.subjects || []).map((subject) => ({
          _id: subject._id,
          name: subject.name || ''
        }))
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'uz'));

    res.json(classes);
  } catch (error) {
    logger.error('Error fetching teacher report classes', {
      error: error.message,
      teacherId: req.user?._id
    });
    res.status(500).json({ message: "Sinflarni yuklashda xatolik yuz berdi" });
  }
});

// @route   GET /api/teacher-reports/report?classId=&year=&month=
// @desc    Tanlangan sinf va oy uchun oylik hisobot ma'lumotlari
// @access  Private/Teacher
router.get('/report', auth, authorize('teacher'), async (req, res) => {
  try {
    const classId = String(req.query.classId || '');
    if (!isValidId(classId)) {
      return res.status(400).json({ message: "Sinf ID noto'g'ri" });
    }

    const now = schoolNow();
    const [nowYear, nowMonth] = now.today.split('-').map(Number);
    const year = req.query.year !== undefined && req.query.year !== '' ? Number(req.query.year) : nowYear;
    const month = req.query.month !== undefined && req.query.month !== '' ? Number(req.query.month) : nowMonth;
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ message: "Yil yoki oy noto'g'ri" });
    }

    const scope = await getTeacherReportScope(req.user._id);
    const classScope = scope.find((item) => String(item._id) === classId);
    if (!classScope) {
      return res.status(403).json({ message: "Bu sinf bo'yicha hisobot ko'rish huquqingiz yo'q" });
    }

    const classDoc = await Class.findById(classId).select('name grade section students').lean();
    if (!classDoc) {
      return res.status(404).json({ message: 'Sinf topilmadi' });
    }

    const data = await buildReportData({
      teacher: req.user,
      classDoc,
      classScope,
      year,
      month
    });

    res.json(data);
  } catch (error) {
    logger.error('Error building teacher monthly report', {
      error: error.message,
      teacherId: req.user?._id
    });
    res.status(500).json({ message: "Hisobot ma'lumotlarini yuklashda xatolik yuz berdi" });
  }
});

// @route   PUT /api/teacher-reports/report
// @desc    Oylik hisobotni saqlash (dars mavzulari, o'quvchi natijalari, xulosalar)
// @access  Private/Teacher
router.put('/report', auth, authorize('teacher'), async (req, res) => {
  try {
    const teacherId = req.user._id;
    const body = req.body || {};
    const classId = String(body.classId || '');
    const year = Number(body.year);
    const month = Number(body.month);

    if (!isValidId(classId)) {
      return res.status(400).json({ message: "Sinf ID noto'g'ri" });
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ message: "Yil yoki oy noto'g'ri" });
    }

    const scope = await getTeacherReportScope(teacherId);
    const classScope = scope.find((item) => String(item._id) === classId);
    if (!classScope) {
      return res.status(403).json({ message: "Bu sinf bo'yicha hisobot saqlash huquqingiz yo'q" });
    }

    const classDoc = await Class.findById(classId).select('name grade section').lean();
    if (!classDoc) {
      return res.status(404).json({ message: 'Sinf topilmadi' });
    }

    const monthPrefix = `${year}-${pad2(month)}-`;

    const cleanLessons = [];
    const lessonKeys = new Set();
    if (Array.isArray(body.lessons)) {
      for (const raw of body.lessons.slice(0, 500)) {
        if (!raw || typeof raw !== 'object') continue;
        const key = cleanLine(raw.key, 160);
        const date = typeof raw.date === 'string' ? raw.date.trim() : '';
        if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !date.startsWith(monthPrefix) || lessonKeys.has(key)) continue;
        lessonKeys.add(key);
        const subjectId = isValidId(String(raw.subjectId || '')) ? String(raw.subjectId) : null;
        const periodIndex = parseInt(raw.periodIndex, 10);
        cleanLessons.push({
          key,
          date,
          weekday: cleanLine(raw.weekday, 12),
          periodIndex: Number.isFinite(periodIndex) && periodIndex >= 0 ? periodIndex : 0,
          startTime: cleanLine(raw.startTime, 10),
          endTime: cleanLine(raw.endTime, 10),
          subjectId,
          subjectName: cleanLine(raw.subjectName, 120),
          topic: cleanText(raw.topic, 500),
          isSubstitution: Boolean(raw.isSubstitution)
        });
      }
    }

    const cleanStudents = [];
    const seenStudents = new Set();
    if (Array.isArray(body.students)) {
      for (const raw of body.students.slice(0, 300)) {
        if (!raw || typeof raw !== 'object') continue;
        const studentId = String(raw.student || '');
        if (!isValidId(studentId) || seenStudents.has(studentId)) continue;
        seenStudents.add(studentId);

        const results = [];
        const rawResults = raw.results && typeof raw.results === 'object' && !Array.isArray(raw.results)
          ? raw.results
          : {};
        for (const [lessonKey, value] of Object.entries(rawResults)) {
          if (!lessonKeys.has(lessonKey)) continue;
          results.push({
            lessonKey,
            value: value === null || value === undefined ? '' : cleanLine(value, 30)
          });
        }

        const rawSummary = raw.summary && typeof raw.summary === 'object' && !Array.isArray(raw.summary)
          ? raw.summary
          : {};

        cleanStudents.push({
          student: studentId,
          firstName: cleanLine(raw.firstName, 80),
          lastName: cleanLine(raw.lastName, 80),
          studentId: cleanLine(raw.studentId, 60),
          results,
          monthlyResult: cleanText(raw.monthlyResult, 100),
          summary: {
            learned: cleanText(rawSummary.learned, 1000),
            struggling: cleanText(rawSummary.struggling, 1000),
            correcting: cleanText(rawSummary.correcting, 1000)
          }
        });
      }
    }

    // Eski umumiy xulosa maydoni (har bir o'quvchi xulosasi endi students[].summary da)
    const summary = body.summary && typeof body.summary === 'object' ? body.summary : {};
    const cleanSummary = {
      learned: cleanText(summary.learned, 4000),
      struggling: cleanText(summary.struggling, 4000),
      correcting: cleanText(summary.correcting, 4000)
    };

    const status = body.status === 'submitted' ? 'submitted' : 'draft';
    const saved = await TeacherMonthlyReport.findOneAndUpdate(
      { teacher: teacherId, classId, year, month },
      {
        $set: {
          teacher: teacherId,
          classId,
          className: getClassLabel(classDoc),
          year,
          month,
          lessons: cleanLessons,
          students: cleanStudents,
          summary: cleanSummary,
          status,
          submittedAt: status === 'submitted' ? new Date() : null
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
    ).lean();

    res.json({
      message: 'Hisobot saqlandi',
      _id: saved._id,
      status: saved.status,
      updatedAt: saved.updatedAt,
      submittedAt: saved.submittedAt
    });
  } catch (error) {
    logger.error('Error saving teacher monthly report', {
      error: error.message,
      teacherId: req.user?._id
    });
    res.status(500).json({ message: "Hisobotni saqlashda xatolik yuz berdi" });
  }
});

// @route   GET /api/teacher-reports/pending
// @desc    Topshirilmagan oylik hisobotlar (kirishdagi ogohlantirish uchun)
// @access  Private/Teacher
router.get('/pending', auth, authorize('teacher'), async (req, res) => {
  try {
    const teacherId = req.user._id;
    const scope = await getTeacherReportScope(teacherId);
    const now = schoolNow();
    const [nowYear, nowMonth] = now.today.split('-').map(Number);
    const prevYear = nowMonth === 1 ? nowYear - 1 : nowYear;
    const prevMonth = nowMonth === 1 ? 12 : nowMonth - 1;

    const months = [
      { year: nowYear, month: nowMonth, isCurrent: true },
      { year: prevYear, month: prevMonth, isCurrent: false }
    ];

    if (scope.length === 0) {
      return res.json({ pending: [], today: now.today });
    }

    const classIds = scope.map((item) => item._id);
    const [classDocs, reports] = await Promise.all([
      Class.find({ _id: { $in: classIds } }).select('name grade section').lean(),
      TeacherMonthlyReport.find({
        teacher: teacherId,
        classId: { $in: classIds },
        $or: months.map((item) => ({ year: item.year, month: item.month }))
      }).select('classId year month status submittedAt').lean()
    ]);

    const classDocById = new Map(classDocs.map((cls) => [String(cls._id), cls]));
    const reportByKey = new Map(
      reports.map((item) => [`${String(item.classId)}|${item.year}|${item.month}`, item])
    );

    const pending = [];
    for (const classScope of scope) {
      const classId = String(classScope._id);
      const classDoc = classDocById.get(classId);
      const className = getClassLabel(classDoc || classScope);

      for (const item of months) {
        const report = reportByKey.get(`${classId}|${item.year}|${item.month}`);
        if (report?.status === 'submitted') continue;

        const deadline = makeDateKey(item.year, item.month, daysInMonth(item.year, item.month));
        const todayTs = new Date(`${now.today}T00:00:00.000Z`).getTime();
        const deadlineTs = new Date(`${deadline}T00:00:00.000Z`).getTime();
        const daysLeft = Math.round((deadlineTs - todayTs) / DAY_MS);

        // Joriy oy ogohlantirishi faqat oyning oxirgi kunlari yaqinlashganda
        // ko'rsatiladi; o'tgan oy topshirilmagan bo'lsa darhol ogohlantiriladi.
        if (item.isCurrent && daysLeft > 5) continue;

        if (!item.isCurrent) {
          const startUTC = new Date(Date.UTC(item.year, item.month - 1, 1));
          const endUTC = new Date(Date.UTC(item.year, item.month, 1));
          const hasSchedule = await Schedule.exists({
            classId: classScope._id,
            isActive: true,
            startDate: { $lt: endUTC },
            endDate: { $gte: startUTC }
          });
          if (!hasSchedule && !report) continue;
        }

        pending.push({
          classId,
          className,
          year: item.year,
          month: item.month,
          isCurrent: item.isCurrent,
          status: report?.status || 'none',
          submittedAt: report?.submittedAt || null,
          deadline,
          daysLeft,
          isOverdue: daysLeft < 0
        });
      }
    }

    pending.sort((a, b) => (
      Number(b.isCurrent) - Number(a.isCurrent) ||
      String(a.className).localeCompare(String(b.className), 'uz')
    ));

    res.json({ pending, today: now.today });
  } catch (error) {
    logger.error('Error loading pending teacher reports', {
      error: error.message,
      teacherId: req.user?._id
    });
    res.status(500).json({ message: "Kutilayotgan hisobotlarni yuklashda xatolik yuz berdi" });
  }
});

// Boshqa modullar (masalan, Pro avtomatlashtirish) uchun ichki yordamchilar
router.buildReportData = buildReportData;
router.getTeacherReportScope = getTeacherReportScope;

module.exports = router;
