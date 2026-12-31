const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Class = require('../../models/academic/Class');
const Grade = require('../../models/academic/Grade');
const TeacherLessonPlan = require('../../models/academic/TeacherLessonPlan');
const Schedule = require('../../models/scheduling/Schedule');
const Holiday = require('../../models/scheduling/Holiday');
const LessonSubstitution = require('../../models/scheduling/LessonSubstitution');
const TeacherLesson = require('../../models/scheduling/TeacherLesson');
const { auth, authorize } = require('../../middleware/auth');
const logger = require('../../utils/logger');
const { getTeacherJournalScope } = require('../../services/teacherAccessResolver');
const { dailyFilter, schoolNow, dayKey, timeToMinutes } = require('../../services/dailyGrading');

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86400000;

const pad2 = (n) => String(n).padStart(2, '0');
const isValidId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);
const isValidDateKey = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) &&
  !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime());

const dateRangeUTC = (dateKey) => {
  const start = new Date(`${dateKey}T00:00:00.000Z`);
  return { $gte: start, $lt: new Date(start.getTime() + DAY_MS) };
};
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const makeDateKey = (year, month, day) => `${year}-${pad2(month)}-${pad2(day)}`;
const weekdayNameOf = (dateKey) => WEEKDAYS[new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()];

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

const fullName = (user) => (
  [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim()
);

async function getTeacherPlanScope(teacherId) {
  const scope = await getTeacherJournalScope(teacherId);
  return scope.filter((item) => (item.subjects || []).length > 0);
}

function collectHolidayDates(holidays, schedules, monthStartKey, monthEndKey) {
  const result = new Set();
  const addRange = (startKey, endKey) => {
    const start = startKey < monthStartKey ? monthStartKey : startKey;
    const end = endKey > monthEndKey ? monthEndKey : endKey;
    if (!isValidDateKey(start) || !isValidDateKey(end) || start > end) return;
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
    addRange(dayKey(holiday.date), dayKey(holiday.endDate || holiday.date));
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

const compareSlots = (a, b) => {
  const dateCompare = String(a.date || '').localeCompare(String(b.date || ''));
  if (dateCompare !== 0) return dateCompare;
  const timeCompare = (timeToMinutes(a.startTime) ?? 0) - (timeToMinutes(b.startTime) ?? 0);
  if (timeCompare !== 0) return timeCompare;
  const classCompare = String(a.className || '').localeCompare(String(b.className || ''), 'uz');
  if (classCompare !== 0) return classCompare;
  return String(a.subjectName || '').localeCompare(String(b.subjectName || ''), 'uz');
};

async function buildLessonPlanOverview({ teacher, year, month, classFilter }) {
  const teacherId = String(teacher._id);
  const scope = await getTeacherPlanScope(teacher._id);
  const classes = scope.filter((item) => !classFilter || String(item._id) === classFilter);
  const classIds = classes.map((item) => item._id);

  const monthStartKey = makeDateKey(year, month, 1);
  const monthEndKey = makeDateKey(year, month, daysInMonth(year, month));
  const monthStartUTC = new Date(`${monthStartKey}T00:00:00.000Z`);
  const monthEndExclusiveUTC = new Date(Date.UTC(year, month, 1));
  const todayKey = schoolNow().today;

  if (classIds.length === 0) {
    return {
      year,
      month,
      today: todayKey,
      classes: [],
      items: [],
      stats: { total: 0, completed: 0, missing: 0, absent: 0, shifted: 0, substitution: 0 }
    };
  }

  const [schedules, allHolidays, substitutions, teacherLessons, savedPlans, dailyGrades] = await Promise.all([
    Schedule.find({
      classId: { $in: classIds },
      isActive: true,
      startDate: { $lt: monthEndExclusiveUTC },
      endDate: { $gte: monthStartUTC }
    })
      .sort({ startDate: -1 })
      .populate('schedule.periods.subject', 'name')
      .populate('schedule.periods.teacher', 'firstName lastName')
      .lean(),
    Holiday.find({
      isActive: true,
      date: { $lt: monthEndExclusiveUTC },
      $or: [{ endDate: null }, { endDate: { $gte: monthStartUTC } }]
    }).select('date endDate').lean(),
    LessonSubstitution.find({
      classId: { $in: classIds },
      date: { $gte: monthStartUTC, $lt: monthEndExclusiveUTC },
      status: { $ne: 'rejected' }
    })
      .populate('originalTeacher', 'firstName lastName')
      .populate('substituteTeacher', 'firstName lastName')
      .populate('subject', 'name')
      .lean(),
    TeacherLesson.find({ teacher: teacherId, classId: { $in: classIds } })
      .populate('subject', 'name')
      .lean(),
    TeacherLessonPlan.find({
      teacher: teacherId,
      $or: [
        { date: { $gte: monthStartKey, $lte: monthEndKey } },
        { originalDate: { $gte: monthStartKey, $lte: monthEndKey } }
      ]
    }).lean(),
    Grade.find({
      teacher: teacherId,
      class: { $in: classIds },
      date: { $gte: monthStartUTC, $lt: monthEndExclusiveUTC },
      ...dailyFilter
    }).select('class subject date').lean()
  ]);

  const holidayDates = collectHolidayDates(allHolidays, schedules, monthStartKey, monthEndKey);

  const classById = new Map(classes.map((item) => [String(item._id), item]));
  const subjectNames = new Map();
  for (const item of classes) {
    for (const subject of item.subjects || []) {
      if (subject._id) subjectNames.set(String(subject._id), subject.name || '');
    }
  }
  for (const schedule of schedules) {
    for (const day of schedule.schedule || []) {
      for (const period of day.periods || []) {
        const id = subjectIdOf(period.subject);
        if (id && period.subject?.name) subjectNames.set(id, period.subject.name);
      }
    }
  }
  for (const sub of substitutions) {
    const id = subjectIdOf(sub.subject);
    if (id && sub.subject?.name) subjectNames.set(id, sub.subject.name);
  }
  for (const lesson of teacherLessons) {
    const id = subjectIdOf(lesson.subject);
    if (id && lesson.subject?.name) subjectNames.set(id, lesson.subject.name);
  }

  const subsByKey = new Map();
  for (const sub of substitutions) {
    const key = `${String(sub.classId)}|${dayKey(sub.date)}|${sub.periodIndex}`;
    if (!subsByKey.has(key)) subsByKey.set(key, sub);
  }

  const slots = [];
  const slotKeys = new Set();
  const pushSlot = (slot) => {
    if (!slot || !slot.slotKey || slotKeys.has(slot.slotKey)) return;
    if (!slot.isAbsent && !slot.subjectId) return;
    slotKeys.add(slot.slotKey);
    slots.push(slot);
  };

  const startTs = new Date(`${monthStartKey}T00:00:00.000Z`).getTime();
  const endTs = new Date(`${monthEndKey}T00:00:00.000Z`).getTime();

  for (let ts = startTs; ts <= endTs; ts += DAY_MS) {
    const dateKey = new Date(ts).toISOString().slice(0, 10);
    if (holidayDates.has(dateKey)) continue;
    const dayName = WEEKDAYS[new Date(ts).getUTCDay()];
    const range = dateRangeUTC(dateKey);

    for (const cls of classes) {
      const classId = String(cls._id);
      const className = getClassLabel(cls);
      const clsSchedules = schedules.filter((item) => String(item.classId) === classId);
      const schedule = clsSchedules.find((item) => (
        new Date(item.startDate).getTime() < range.$lt.getTime() &&
        new Date(item.endDate).getTime() >= range.$gte.getTime()
      ));

      if (schedule) {
        const daySchedule = (schedule.schedule || []).find((item) => item.day === dayName);
        if (!daySchedule) continue;

        (daySchedule.periods || []).forEach((period, index) => {
          const sub = subsByKey.get(`${classId}|${dateKey}|${index}`) || null;
          const periodSubjectId = subjectIdOf(period.subject);
          const subSubjectId = sub ? subjectIdOf(sub.subject) : '';
          const subjectId = periodSubjectId || subSubjectId;
          const subjectName = subjectId ? (subjectNames.get(subjectId) || '') : '';
          const startTime = period.startTime || sub?.startTime || '';
          const endTime = period.endTime || sub?.endTime || '';
          const baseKey = `${dateKey}|${classId}|${subjectId || 'fan'}|${startTime}|p${index}`;
          const originalTeacherId = idOf(period.teacher) || (sub ? idOf(sub.originalTeacher) : '');
          const substituteTeacherId = sub ? idOf(sub.substituteTeacher) : '';
          const substitutedByOther = Boolean(sub && originalTeacherId === teacherId && substituteTeacherId && substituteTeacherId !== teacherId);
          const isMySubstitution = Boolean(sub && substituteTeacherId === teacherId && originalTeacherId !== teacherId);

          if (substitutedByOther) {
            pushSlot({
              slotKey: `${baseKey}|absent`,
              date: dateKey,
              originalDate: dateKey,
              weekday: dayName,
              periodIndex: index,
              startTime,
              endTime,
              classId,
              className,
              subjectId: subjectId || null,
              subjectName,
              isSubstitution: false,
              isAbsent: true,
              shifted: false,
              substituteName: fullName(sub.substituteTeacher),
              absentReason: sub.reason || ''
            });
            return;
          }

          if (isMySubstitution) {
            pushSlot({
              slotKey: `${baseKey}|sub`,
              date: dateKey,
              originalDate: dateKey,
              weekday: dayName,
              periodIndex: index,
              startTime,
              endTime,
              classId,
              className,
              subjectId: subjectId || null,
              subjectName,
              isSubstitution: true,
              isAbsent: false,
              shifted: false,
              substituteFor: fullName(sub.originalTeacher),
              substituteReason: sub.reason || ''
            });
            return;
          }

          if (originalTeacherId !== teacherId) return;
          if (sub) return;

          pushSlot({
            slotKey: baseKey,
            date: dateKey,
            originalDate: dateKey,
            weekday: dayName,
            periodIndex: index,
            startTime,
            endTime,
            classId,
            className,
            subjectId: subjectId || null,
            subjectName,
            isSubstitution: false,
            isAbsent: false,
            shifted: false
          });
        });
        continue;
      }

      // Rasmiy jadval hali yaratilmagan bo'lsa — o'qituvchining shaxsiy
      // haftalik dars ro'yxatidan foydalanamiz.
      const personal = teacherLessons
        .filter((item) => String(item.classId) === classId && item.day === dayName)
        .slice()
        .sort((a, b) => (timeToMinutes(a.startTime) ?? 0) - (timeToMinutes(b.startTime) ?? 0));
      personal.forEach((item, index) => {
        const subjectId = subjectIdOf(item.subject);
        pushSlot({
          slotKey: `${dateKey}|${classId}|${subjectId || 'fan'}|${item.startTime || ''}|p${index}`,
          date: dateKey,
          originalDate: dateKey,
          weekday: dayName,
          periodIndex: index,
          startTime: item.startTime || '',
          endTime: item.endTime || '',
          classId,
          className,
          subjectId: subjectId || null,
          subjectName: item.subject?.name || subjectNames.get(subjectId) || '',
          isSubstitution: false,
          isAbsent: false,
          shifted: false
        });
      });
    }
  }

  // Jadvalda davri topilmagan, lekin o'qituvchi o'rinbosar bo'lgan darslar
  for (const sub of substitutions) {
    if (idOf(sub.substituteTeacher) !== teacherId) continue;
    if (idOf(sub.originalTeacher) === teacherId) continue;
    const classId = String(sub.classId);
    if (!classById.has(classId)) continue;
    const dateKey = dayKey(sub.date);
    if (dateKey < monthStartKey || dateKey > monthEndKey) continue;
    if (holidayDates.has(dateKey)) continue;
    const subjectId = subjectIdOf(sub.subject);
    const startTime = sub.startTime || '';
    const covered = slots.some((item) => (
      item.date === dateKey &&
      item.classId === classId &&
      String(item.subjectId || '') === subjectId &&
      item.startTime === startTime &&
      item.isSubstitution
    ));
    if (covered) continue;
    const cls = classById.get(classId) || {};
    pushSlot({
      slotKey: `${dateKey}|${classId}|${subjectId || 'fan'}|${startTime}|p${sub.periodIndex ?? 0}|sub`,
      date: dateKey,
      originalDate: dateKey,
      weekday: weekdayNameOf(dateKey),
      periodIndex: sub.periodIndex ?? 0,
      startTime,
      endTime: sub.endTime || '',
      classId,
      className: getClassLabel(cls),
      subjectId: subjectId || null,
      subjectName: subjectNames.get(subjectId) || sub.subject?.name || '',
      isSubstitution: true,
      isAbsent: false,
      shifted: false,
      substituteFor: fullName(sub.originalTeacher),
      substituteReason: sub.reason || ''
    });
  }

  // O'qituvchi jadvaldan tashqari (masalan, boshqa kuni o'rniga kirib yoki
  // darsdan tashqari holat tufayli oldinroq) dars o'tkazgan bo'lsa — keyingi
  // rejalashtirilgan dars rejasini shu haqiqiy sanaga avtomatik ko'chiramiz.
  const coveredLesson = new Set(
    slots
      .filter((slot) => !slot.isAbsent)
      .map((slot) => `${slot.classId}|${String(slot.subjectId || '')}|${slot.date}`)
  );
  const regularCovered = new Set(
    slots
      .filter((slot) => !slot.isAbsent && !slot.isSubstitution)
      .map((slot) => `${slot.classId}|${String(slot.subjectId || '')}|${slot.date}`)
  );

  const gradeActual = new Set();
  for (const grade of dailyGrades) {
    if (!grade.class || !grade.subject || !grade.date) continue;
    const classId = String(grade.class);
    if (!classById.has(classId)) continue;
    const dateKey = dayKey(grade.date);
    if (dateKey < monthStartKey || dateKey > monthEndKey) continue;
    if (holidayDates.has(dateKey)) continue;
    gradeActual.add(`${classId}|${String(grade.subject)}|${dateKey}`);
  }

  // O'rinbosar sifatida o'tilgan darslar ham haqiqiy o'tilgan kun hisoblanadi:
  // shu sinf+fan bo'yicha keyingi rejalashtirilgan dars shu sanaga ko'chadi.
  const substitutionActual = new Set();
  for (const slot of slots) {
    if (!slot.isSubstitution || slot.isAbsent) continue;
    substitutionActual.add(`${slot.classId}|${String(slot.subjectId || '')}|${slot.date}`);
  }

  const sortedActual = [...new Set([...gradeActual, ...substitutionActual])].sort((a, b) => {
    const aParts = a.split('|');
    const bParts = b.split('|');
    return aParts[2].localeCompare(bParts[2]) || a.localeCompare(b);
  });

  for (const actualKey of sortedActual) {
    if (substitutionActual.has(actualKey)) {
      if (regularCovered.has(actualKey)) continue;
    } else if (coveredLesson.has(actualKey)) {
      continue;
    }
    const [classId, subjectId, actualDate] = actualKey.split('|');
    const candidates = slots
      .filter((slot) => (
        slot.classId === classId &&
        String(slot.subjectId || '') === subjectId &&
        !slot.isAbsent &&
        !slot.isSubstitution &&
        !slot.shifted &&
        slot.date > actualDate
      ))
      .sort(compareSlots);
    const candidate = candidates.find((slot) => !slots.some((other) => (
      other !== slot &&
      other.classId === slot.classId &&
      String(other.subjectId || '') === String(slot.subjectId || '') &&
      other.date === actualDate &&
      other.startTime === slot.startTime
    )));
    if (!candidate) continue;

    candidate.shifted = true;
    candidate.originalDate = candidate.originalDate || candidate.date;
    candidate.date = actualDate;
    candidate.weekday = weekdayNameOf(actualDate);
    coveredLesson.add(`${candidate.classId}|${String(candidate.subjectId || '')}|${actualDate}`);
    regularCovered.add(`${candidate.classId}|${String(candidate.subjectId || '')}|${actualDate}`);

    // O'rinbosarlik darsi keyingi rejalashtirilgan darsni shu sanaga
    // ko'chirgan bo'lsa, alohida o'rinbosarlik qatori takrorlanmasin.
    if (substitutionActual.has(actualKey)) {
      for (const subSlot of slots) {
        if (
          subSlot.isSubstitution && !subSlot.isAbsent &&
          subSlot.classId === classId &&
          String(subSlot.subjectId || '') === subjectId &&
          subSlot.date === actualDate
        ) {
          subSlot.duplicateOfShift = true;
        }
      }
    }
  }

  const visibleSlots = slots.filter((slot) => !slot.duplicateOfShift);

  // Saqlangan rejalarni slotKey bo'yicha biriktiramiz — dars sanasi
  // ko'chsa ham reja o'sha slot bilan birga ko'chadi.
  const savedByKey = new Map((savedPlans || []).map((item) => [item.slotKey, item]));
  const items = visibleSlots.map((slot) => {
    const saved = savedByKey.get(slot.slotKey);
    const topic = saved?.topic || '';
    const plan = saved?.plan || '';
    const homework = saved?.homework || '';
    return {
      ...slot,
      topic,
      plan,
      homework,
      saved: Boolean(saved),
      complete: !slot.isAbsent && Boolean(topic.trim() && plan.trim()),
      updatedAt: saved?.updatedAt || null
    };
  }).sort(compareSlots);

  const activeItems = items.filter((item) => !item.isAbsent);
  const stats = {
    total: activeItems.length,
    completed: activeItems.filter((item) => item.complete).length,
    missing: activeItems.filter((item) => !item.complete).length,
    absent: items.length - activeItems.length,
    shifted: activeItems.filter((item) => item.shifted).length,
    substitution: activeItems.filter((item) => item.isSubstitution).length
  };

  return {
    year,
    month,
    today: todayKey,
    classes: classes
      .map((cls) => ({ _id: String(cls._id), name: getClassLabel(cls) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'uz')),
    items,
    stats
  };
}

// @route   GET /api/teacher-lesson-plans?year=&month=&classId=
// @desc    O'qituvchi dars rejalari (oy bo'yicha barcha sinflar)
// @access  Private/Teacher
router.get('/', auth, authorize('teacher'), async (req, res) => {
  try {
    const now = schoolNow();
    const [nowYear, nowMonth] = now.today.split('-').map(Number);
    const year = req.query.year !== undefined && req.query.year !== '' ? Number(req.query.year) : nowYear;
    const month = req.query.month !== undefined && req.query.month !== '' ? Number(req.query.month) : nowMonth;
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ message: "Yil yoki oy noto'g'ri" });
    }
    const classFilter = isValidId(String(req.query.classId || '')) ? String(req.query.classId) : '';

    const data = await buildLessonPlanOverview({
      teacher: req.user,
      year,
      month,
      classFilter
    });
    res.json(data);
  } catch (error) {
    logger.error('Error loading teacher lesson plans', {
      error: error.message,
      teacherId: req.user?._id
    });
    res.status(500).json({ message: "Dars rejalarini yuklashda xatolik yuz berdi" });
  }
});

// @route   PUT /api/teacher-lesson-plans
// @desc    Dars rejasini saqlash (bitta yoki bir nechta)
// @access  Private/Teacher
router.put('/', auth, authorize('teacher'), async (req, res) => {
  try {
    const teacherId = req.user._id;
    const body = req.body || {};
    const rawPlans = Array.isArray(body.plans) ? body.plans : [body.plan || body];
    if (!Array.isArray(rawPlans) || rawPlans.length === 0) {
      return res.status(400).json({ message: 'Saqlash uchun dars rejasi kerak' });
    }
    if (rawPlans.length > 200) {
      return res.status(400).json({ message: "Bir vaqtda 200 tadan ko'p reja saqlab bo'lmaydi" });
    }

    const scope = await getTeacherPlanScope(teacherId);
    const classMap = new Map();
    for (const item of scope) {
      classMap.set(String(item._id), {
        className: getClassLabel(item),
        subjects: new Map((item.subjects || []).map((subject) => [String(subject._id), subject.name || '']))
      });
    }

    const cleanPlans = [];
    const seenKeys = new Set();
    for (const raw of rawPlans) {
      if (!raw || typeof raw !== 'object') continue;
      const slotKey = cleanLine(raw.slotKey || raw.key, 220);
      const classId = String(raw.classId || '');
      const subjectId = String(raw.subjectId || raw.subject || '');
      const date = String(raw.date || '').trim();
      if (!slotKey) return res.status(400).json({ message: 'Dars kaliti (slotKey) kerak' });
      if (!isValidId(classId) || !classMap.has(classId)) {
        return res.status(403).json({ message: "Bu sinf bo'yicha dars rejasi saqlash huquqingiz yo'q" });
      }
      const classInfo = classMap.get(classId);
      if (!isValidId(subjectId) || !classInfo.subjects.has(subjectId)) {
        return res.status(403).json({ message: "Bu fan bo'yicha dars rejasi saqlash huquqingiz yo'q" });
      }
      if (!isValidDateKey(date)) return res.status(400).json({ message: "Dars sanasi noto'g'ri" });
      const originalDate = isValidDateKey(raw.originalDate) ? String(raw.originalDate) : date;

      const topic = cleanLine(raw.topic, 300);
      const plan = cleanText(raw.plan, 4000);
      if (!topic || !plan) {
        return res.status(400).json({ message: 'Mavzu va dars rejasini to\'ldirish majburiy' });
      }
      const homework = cleanText(raw.homework, 500);
      const periodIndexNumber = parseInt(raw.periodIndex, 10);
      const periodIndex = Number.isFinite(periodIndexNumber) && periodIndexNumber >= 0 ? periodIndexNumber : 0;
      const timePattern = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
      const startTime = timePattern.test(String(raw.startTime || '')) ? String(raw.startTime) : '';
      const endTime = timePattern.test(String(raw.endTime || '')) ? String(raw.endTime) : '';

      if (seenKeys.has(slotKey)) continue;
      seenKeys.add(slotKey);
      cleanPlans.push({
        teacher: teacherId,
        slotKey,
        classId,
        className: classInfo.className,
        subject: subjectId,
        subjectName: classInfo.subjects.get(subjectId) || '',
        date,
        originalDate,
        weekday: cleanLine(raw.weekday, 12),
        periodIndex,
        startTime,
        endTime,
        topic,
        plan,
        homework,
        isSubstitution: Boolean(raw.isSubstitution)
      });
    }

    if (cleanPlans.length === 0) {
      return res.status(400).json({ message: "Saqlash uchun to'g'ri dars rejasi yuborilmadi" });
    }

    const saved = [];
    for (const planData of cleanPlans) {
      const updated = await TeacherLessonPlan.findOneAndUpdate(
        { teacher: teacherId, slotKey: planData.slotKey },
        { $set: planData },
        { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
      ).lean();
      saved.push(updated);
    }

    res.json({
      message: cleanPlans.length > 1 ? "Dars rejalar saqlandi" : 'Dars rejasi saqlandi',
      savedCount: saved.length,
      plans: saved
    });
  } catch (error) {
    logger.error('Error saving teacher lesson plans', {
      error: error.message,
      teacherId: req.user?._id
    });
    res.status(500).json({ message: "Dars rejalarini saqlashda xatolik yuz berdi" });
  }
});

module.exports = router;
