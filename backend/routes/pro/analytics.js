const express = require('express');
const mongoose = require('mongoose');
const Class = require('../../models/academic/Class');
const Grade = require('../../models/academic/Grade');
const Attendance = require('../../models/academic/Attendance');
const { auth, authorize } = require('../../middleware/auth');
const { requirePro } = require('../../middleware/pro');
const { getTeacherJournalScope } = require('../../services/teacherAccessResolver');

const router = express.Router();

const DAY_MS = 86400000;

const isValidId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);

const getClassLabel = (cls) => {
  if (cls?.name) return cls.name;
  return [cls?.grade, cls?.section]
    .filter((value) => value !== undefined && value !== null && value !== '')
    .join('-') || 'Sinf';
};

const fullName = (user) => (
  [user?.lastName, user?.firstName].filter(Boolean).join(' ').trim() ||
  [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
  'O\'quvchi'
);

const SCHOOL_TZ_OFFSET_MS = 5 * 60 * 60 * 1000;

// Maktab vaqti UTC+5: sanalar UTC yarim tunida saqlanadi, lekin "bugun"
// chegarasini maktab kuniga moslab hisoblaymiz.
const toDayKey = (date) => {
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Date(parsed.getTime() + SCHOOL_TZ_OFFSET_MS).toISOString().slice(0, 10);
};

const startOfSchoolDayUTC = (dayKey) => new Date(`${dayKey}T00:00:00.000Z`);

// Bahoni foizga keltiramiz:
// - kundalik baholar 0..5 shkalada (maxScore maydoniga qaramay, chunki eski
//   yozuvlarda u sxema default'i bo'yicha 100 bo'lib qolgan);
// - imtihonlar examMaxScore (bo'lmasa maxScore, u ham bo'lmasa 100) bo'yicha.
const gradePercent = (grade) => {
  const score = Number(grade?.score);
  if (!Number.isFinite(score)) return null;
  let max = 5;
  if (grade?.isExam) {
    const examMax = Number(grade?.examMaxScore);
    const maxScore = Number(grade?.maxScore);
    if (Number.isFinite(examMax) && examMax > 0) max = examMax;
    else if (Number.isFinite(maxScore) && maxScore > 0) max = maxScore;
    else max = 100;
  } else if (score > 5) {
    const maxScore = Number(grade?.maxScore);
    max = Number.isFinite(maxScore) && maxScore > 0 ? maxScore : 100;
  }
  return Math.max(0, Math.min(100, (score / max) * 100));
};

const averageOf = (values) => {
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length === 0) return null;
  return Math.round((clean.reduce((sum, value) => sum + value, 0) / clean.length) * 10) / 10;
};

const formatShortDate = (date) => {
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  return `${day}.${month}`;
};

const attendanceStatus = (record) => String(record?.status || '').toLowerCase();
const isPresent = (record) => ['present', 'keldi'].includes(attendanceStatus(record));
const isLate = (record) => ['late', 'kechikdi'].includes(attendanceStatus(record));
const isAbsent = (record) => ['absent', 'kelmadi', 'excused', 'sababli'].includes(attendanceStatus(record));

const pearson = (pairs) => {
  const usable = pairs.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (usable.length < 3) return null;
  const n = usable.length;
  const meanX = usable.reduce((sum, [x]) => sum + x, 0) / n;
  const meanY = usable.reduce((sum, [, y]) => sum + y, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (const [x, y] of usable) {
    const dx = x - meanX;
    const dy = y - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return null;
  return Math.round((num / Math.sqrt(denX * denY)) * 100) / 100;
};

// GET /api/pro/analytics?classId=&subjectId=&days=90
router.get('/', auth, authorize('teacher'), requirePro, async (req, res) => {
  try {
    const teacherId = String(req.user._id);
    const scope = await getTeacherJournalScope(req.user._id);
    const scopeClasses = scope.filter((item) => item && item._id);

    const classIdFilter = String(req.query.classId || '');
    const subjectIdFilter = String(req.query.subjectId || '');
    const daysRaw = Number(req.query.days);
    const days = [30, 90, 180].includes(daysRaw) ? daysRaw : 90;

    const selectedClasses = classIdFilter
      ? scopeClasses.filter((item) => String(item._id) === classIdFilter)
      : scopeClasses;

    const now = new Date();
    const todayKey = toDayKey(now);
    const todayStart = startOfSchoolDayUTC(todayKey);
    const todayEnd = new Date(todayStart.getTime() + DAY_MS);
    const fromDate = new Date(todayStart.getTime() - days * DAY_MS);

    const classIds = selectedClasses.map((item) => item._id);
    const hasSelection = classIds.length > 0;
    const scopeClassIds = scopeClasses.map((item) => item._id);

    // Sinf tanlangan bo'lsa — o'sha sinf fanlari; aks holda (tanlov
    // doirangizda topilmadi) filtrni tiklash uchun barcha sinflar fanlari.
    const scopeSubjectMap = new Map();
    for (const item of (hasSelection ? selectedClasses : scopeClasses)) {
      for (const subject of item.subjects || []) {
        const id = String(subject?._id || '');
        if (!id) continue;
        if (!scopeSubjectMap.has(id)) scopeSubjectMap.set(id, { _id: id, name: subject.name || 'Fan' });
      }
    }

    const [classDocs, classTeacherDocs] = await Promise.all([
      hasSelection
        ? Class.find({ _id: { $in: classIds }, isActive: { $ne: false } })
          .select('name grade section students classTeacher subjects.subject')
          .populate('students', 'firstName lastName studentId isActive')
          .lean()
        : [],
      hasSelection
        ? Class.find({ classTeacher: req.user._id, _id: { $in: classIds } }).select('_id').lean()
        : []
    ]);

    const homeroomClassIds = new Set(classTeacherDocs.map((item) => String(item._id)));
    const classById = new Map(classDocs.map((item) => [String(item._id), item]));

    // Sinf rahbari bo'lgan sinflarda barcha fanlar bo'yicha ma'lumot olinadi
    let homeroomIdsForSubjects = [...homeroomClassIds];
    if (!hasSelection) {
      const fallbackHomeroom = await Class.find({
        classTeacher: req.user._id,
        _id: { $in: scopeClassIds }
      }).select('_id').lean();
      homeroomIdsForSubjects = fallbackHomeroom.map((item) => String(item._id));
    }
    if (homeroomIdsForSubjects.length > 0) {
      const fullHomeroomClasses = await Class.find({ _id: { $in: homeroomIdsForSubjects } })
        .select('subjects.subject')
        .populate('subjects.subject', 'name')
        .lean();
      for (const fullClass of fullHomeroomClasses) {
        for (const item of fullClass?.subjects || []) {
          const id = String(item?.subject?._id || '');
          if (id && !scopeSubjectMap.has(id)) {
            scopeSubjectMap.set(id, { _id: id, name: item.subject.name || 'Fan' });
          }
        }
      }
    }

    if (subjectIdFilter && !isValidId(subjectIdFilter)) {
      return res.status(400).json({ message: "Fan ID noto'g'ri" });
    }
    if (subjectIdFilter && !scopeSubjectMap.has(subjectIdFilter)) {
      return res.status(400).json({ message: "Tanlangan fan sizning darslaringiz ro'yxatida yo'q" });
    }

    const scopePayload = {
      classes: scopeClasses
        .map((item) => ({ _id: String(item._id), name: getClassLabel(item) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'uz')),
      subjects: [...scopeSubjectMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'uz'))
    };

    if (!hasSelection) {
      return res.json({
        period: { days, from: toDayKey(fromDate), to: todayKey },
        scope: scopePayload,
        summary: { studentsCount: 0, average: null, attendanceRate: null, riskCount: 0, trend: null, gradesCount: 0 },
        classes: [],
        subjects: [],
        trend: [],
        students: [],
        correlation: { value: null, label: "Ma'lumot yetarli emas" },
        insights: ["Hozircha tahlil uchun ma'lumot yo'q. Baholar va davomat kiritilgach, bu yerda tahlil paydo bo'ladi."]
      });
    }

    // Sinf rahbari bo'lgan sinflarda barcha fanlar bo'yicha ma'lumot olinadi,
    // boshqa sinflarda esa faqat o'qituvchining o'zi dars beradigan fanlari.
    const homeroomClassIdList = [...homeroomClassIds];
    const nonHomeroomPairs = [];
    for (const item of selectedClasses) {
      if (homeroomClassIds.has(String(item._id))) continue;
      const subjectIdsOfClass = (item.subjects || [])
        .map((subject) => String(subject?._id || ''))
        .filter((id) => isValidId(id));
      if (subjectIdsOfClass.length > 0) {
        nonHomeroomPairs.push({ class: item._id, subject: { $in: subjectIdsOfClass } });
      }
    }

    const gradeFilter = {
      class: { $in: classIds },
      date: { $gte: fromDate, $lt: todayEnd }
    };
    if (subjectIdFilter) gradeFilter.subject = subjectIdFilter;
    gradeFilter.$or = [
      { teacher: req.user._id },
      ...(homeroomClassIdList.length > 0 ? [{ class: { $in: homeroomClassIdList } }] : []),
      ...nonHomeroomPairs
    ];

    const [grades, attendance] = await Promise.all([
      Grade.find(gradeFilter)
        .select('student subject class teacher date score maxScore examMaxScore isExam type')
        .populate('subject', 'name')
        .lean(),
      Attendance.find({
        class: { $in: classIds },
        date: { $gte: fromDate, $lt: todayEnd }
      })
        .select('student class date status')
        .lean()
    ]);

    const studentRecords = new Map();
    const ensureStudent = (id, cls) => {
      const key = String(id);
      if (!studentRecords.has(key)) {
        studentRecords.set(key, {
          _id: key,
          name: '',
          classId: cls ? String(cls._id) : '',
          className: cls ? getClassLabel(cls) : '',
          grades: [],
          attendance: []
        });
      }
      const record = studentRecords.get(key);
      if (!record.name) {
        const student = (cls?.students || []).find((item) => String(item._id) === key);
        if (student) record.name = fullName(student);
      }
      return record;
    };

    for (const cls of classDocs) {
      for (const student of cls.students || []) {
        if (student?.isActive === false) continue;
        ensureStudent(student._id, cls);
      }
    }

    const classByStudent = new Map();
    for (const cls of classDocs) {
      for (const student of cls.students || []) {
        classByStudent.set(String(student._id), cls);
      }
    }

    const studentLookupIds = [...new Set([
      ...studentRecords.keys(),
      ...grades.map((grade) => String(grade.student)),
      ...attendance.map((record) => String(record.student))
    ].filter(Boolean))];

    const missingStudentIds = studentLookupIds.filter((id) => !studentRecords.has(id));
    if (missingStudentIds.length > 0) {
      const users = await require('../../models/users/User')
        .find({ _id: { $in: missingStudentIds } })
        .select('firstName lastName')
        .lean();
      const userById = new Map(users.map((user) => [String(user._id), fullName(user)]));
      for (const id of missingStudentIds) {
        const cls = classByStudent.get(id);
        const record = ensureStudent(id, cls);
        record.name = userById.get(id) || record.name || "O'quvchi";
      }
    }

    for (const grade of grades) {
      const percent = gradePercent(grade);
      if (percent === null) continue;
      const record = ensureStudent(grade.student, classByStudent.get(String(grade.student)));
      record.grades.push({
        percent,
        date: new Date(grade.date),
        subjectId: String(grade.subject?._id || grade.subject || ''),
        subjectName: grade.subject?.name || scopeSubjectMap.get(String(grade.subject?._id || grade.subject))?.name || 'Fan'
      });
    }

    for (const item of attendance) {
      const record = ensureStudent(item.student, classByStudent.get(String(item.student)));
      record.attendance.push({
        date: new Date(item.date),
        status: item.status,
        dayKey: toDayKey(item.date)
      });
    }

    const recentStart = new Date(todayStart.getTime() - 30 * DAY_MS);
    const earlierStart = new Date(todayStart.getTime() - 61 * DAY_MS);
    const students = [];
    const attendanceGradePairs = [];

    for (const record of studentRecords.values()) {
      const gradePercents = record.grades.map((item) => item.percent);
      const average = averageOf(gradePercents);
      const recentAvg = averageOf(
        record.grades.filter((item) => item.date >= recentStart).map((item) => item.percent)
      );
      const earlierAvg = averageOf(
        record.grades
          .filter((item) => item.date >= earlierStart && item.date < recentStart)
          .map((item) => item.percent)
      );
      const trend = recentAvg !== null && earlierAvg !== null
        ? Math.round((recentAvg - earlierAvg) * 10) / 10
        : 0;

      const attTotal = record.attendance.length;
      const presentCount = record.attendance.filter(isPresent).length;
      const lateCount = record.attendance.filter(isLate).length;
      const absentRecords = record.attendance.filter(isAbsent);
      const absentCount = absentRecords.length;
      const absentDays = new Set(absentRecords.map((item) => item.dayKey).filter(Boolean)).size;
      const attendanceRate = attTotal > 0
        ? Math.round(((presentCount + lateCount) / attTotal) * 1000) / 10
        : null;

      const reasons = [];
      if (average !== null && average < 60) {
        reasons.push(`O'rtacha ball past (${Math.round(average)}%)`);
      }
      if (trend <= -10) {
        reasons.push(`Natijalar pasaymoqda (${Math.round(trend)}%)`);
      }
      if (attendanceRate !== null && attendanceRate < 80) {
        reasons.push(`Davomat past (${Math.round(attendanceRate)}%)`);
      }
      if (absentDays >= 3 && attendanceRate !== null && attendanceRate >= 80) {
        reasons.push(`${absentDays} kun dars qoldirgan`);
      }

      const riskLevel = reasons.length === 0
        ? 'none'
        : (reasons.length >= 2 || (average !== null && average < 50) || (attendanceRate !== null && attendanceRate < 70))
          ? 'high'
          : 'medium';

      if (average !== null && attendanceRate !== null) {
        attendanceGradePairs.push([attendanceRate, average]);
      }

      students.push({
        _id: record._id,
        name: record.name || "O'quvchi",
        classId: record.classId,
        className: record.className,
        average: average === null ? null : Math.round(average * 10) / 10,
        trend,
        attendanceRate,
        presentCount,
        absentCount,
        absentDays,
        lateCount,
        attendanceTotal: attTotal,
        gradeCount: record.grades.length,
        riskLevel,
        reasons
      });
    }

    // Sinf statistikasi
    const classStatsMap = new Map();
    for (const cls of classDocs) {
      classStatsMap.set(String(cls._id), {
        _id: String(cls._id),
        name: getClassLabel(cls),
        studentsCount: (cls.students || []).filter((s) => s?.isActive !== false).length,
        averages: [],
        attendanceRates: [],
        riskCount: 0
      });
    }
    for (const student of students) {
      const stat = classStatsMap.get(student.classId);
      if (!stat) continue;
      if (student.average !== null) stat.averages.push(student.average);
      if (student.attendanceRate !== null) stat.attendanceRates.push(student.attendanceRate);
      if (student.riskLevel !== 'none') stat.riskCount += 1;
    }
    const classStats = [...classStatsMap.values()]
      .map((stat) => ({
        _id: stat._id,
        name: stat.name,
        studentsCount: stat.studentsCount,
        average: averageOf(stat.averages),
        attendanceRate: averageOf(stat.attendanceRates),
        riskCount: stat.riskCount
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'uz'));

    // Fan statistikasi
    const subjectStatsMap = new Map();
    for (const grade of grades) {
      const percent = gradePercent(grade);
      if (percent === null) continue;
      const id = String(grade.subject?._id || grade.subject || '');
      if (!id) continue;
      if (!subjectStatsMap.has(id)) {
        subjectStatsMap.set(id, {
          _id: id,
          name: grade.subject?.name || scopeSubjectMap.get(id)?.name || 'Fan',
          values: []
        });
      }
      subjectStatsMap.get(id).values.push(percent);
    }
    const subjectStats = [...subjectStatsMap.values()]
      .map((item) => ({
        _id: item._id,
        name: item.name,
        average: averageOf(item.values),
        gradesCount: item.values.length
      }))
      .sort((a, b) => (a.average ?? 0) - (b.average ?? 0));

    // Oxirgi 8 haftalik o'sish dinamikasi (maktab kuni bo'yicha, bugunni ham o'z ichiga oladi)
    const trendWeeks = [];
    const weekCount = 8;
    for (let i = weekCount - 1; i >= 0; i -= 1) {
      const end = new Date(todayEnd.getTime() - i * 7 * DAY_MS);
      const start = new Date(end.getTime() - 7 * DAY_MS);
      const values = grades
        .filter((grade) => {
          const date = new Date(grade.date);
          return date >= start && date < end;
        })
        .map(gradePercent)
        .filter((value) => value !== null);
      trendWeeks.push({
        label: formatShortDate(start),
        average: averageOf(values),
        gradesCount: values.length
      });
    }

    const validStudents = students.filter((student) => student.average !== null);
    const overallAverage = averageOf(students.map((student) => student.average));
    const overallAttendance = averageOf(students.map((student) => student.attendanceRate));
    const riskCount = students.filter((student) => student.riskLevel !== 'none').length;
    const totalGrades = students.reduce((sum, student) => sum + student.gradeCount, 0);

    const firstHalf = validStudents.length > 0
      ? averageOf(validStudents.map((student) => student.average - student.trend / 2))
      : null;
    const secondHalf = validStudents.length > 0
      ? averageOf(validStudents.map((student) => student.average + student.trend / 2))
      : null;
    const overallTrend = firstHalf !== null && secondHalf !== null
      ? Math.round((secondHalf - firstHalf) * 10) / 10
      : null;

    const correlationValue = pearson(attendanceGradePairs);
    let correlationLabel = "Ma'lumot yetarli emas";
    if (correlationValue !== null) {
      const strength = Math.abs(correlationValue);
      if (strength >= 0.5) {
        correlationLabel = correlationValue > 0
          ? "Davomat va natijalar kuchli bog'liq"
          : "Davomat oshgan sari natijalar pasaymoqda";
      } else if (strength >= 0.25) {
        correlationLabel = correlationValue > 0
          ? "Davomat natijalarga ijobiy ta'sir qiladi"
          : "Davomat va natijalar orasida teskari bog'liqlik bor";
      } else {
        correlationLabel = "Davomat va natijalar orasida sezilarli bog'liqlik yo'q";
      }
    }

    // AI tavsiyalar (ma'lumotlarga asoslangan avtomatik xulosalar)
    const insights = [];
    const risky = students
      .filter((student) => student.riskLevel !== 'none')
      .sort((a, b) => (a.average ?? 100) - (b.average ?? 100));
    if (risky.length > 0) {
      const names = risky.slice(0, 3).map((student) => student.name).join(', ');
      insights.push(
        `Xavf guruhida ${risky.length} ta o'quvchi bor (${names}${risky.length > 3 ? ' va boshqalar' : ''}). ` +
        "Ular bilan individual suhbat o'tkazib, qo'shimcha topshiriqlar bering."
      );
    }
    if (overallAverage !== null && overallAverage < 65) {
      insights.push(
        `Umumiy o'rtacha ball ${Math.round(overallAverage)}% — bu o'rtachadan past. ` +
        "Qiyin mavzularni qayta ko'rib chiqish va mashqlarni ko'paytirish tavsiya etiladi."
      );
    }
    if (overallTrend !== null && overallTrend <= -5) {
      insights.push(
        `So'nggi davrda natijalar ${Math.abs(Math.round(overallTrend))}% ga pasaydi. ` +
        "Sabablarini aniqlash uchun o'quvchilar bilan qayta aloqa qiling."
      );
    }
    if (overallTrend !== null && overallTrend >= 5) {
      insights.push(
        `Ijobiy dinamika: natijalar ${Math.round(overallTrend)}% ga oshdi. ` +
        "Bu muvaffaqiyatli metodikani boshqa sinflarda ham qo'llash mumkin."
      );
    }
    if (subjectStats.length > 1) {
      const weakest = subjectStats[0];
      const strongest = subjectStats[subjectStats.length - 1];
      if (weakest.average !== null && strongest.average !== null) {
        insights.push(
          `Eng past natija «${weakest.name}» fanida (${Math.round(weakest.average)}%). ` +
          `Eng yaxshi natija esa «${strongest.name}» fanida (${Math.round(strongest.average)}%). ` +
          `«${weakest.name}» bo'yicha qo'shimcha amaliy mashg'ulotlar tashkil eting.`
        );
      }
    }
    if (correlationValue !== null && Math.abs(correlationValue) >= 0.25) {
      insights.push(
        `Davomat va baholar orasidagi bog'liqlik koeffitsiyenti ${correlationValue}. ${correlationLabel}. ` +
        (correlationValue > 0
          ? "Dars qoldirishning oldini olsangiz, o'zlashtirish ham oshadi."
          : "Davomat yetarli bo'lsa ham, darsdagi faollikka e'tibor bering.")
      );
    }
    if (classStats.length > 1) {
      const sorted = classStats.filter((item) => item.average !== null).sort((a, b) => b.average - a.average);
      if (sorted.length > 1) {
        insights.push(
          `Sinflar qiyosida «${sorted[0].name}» yetakchi (${Math.round(sorted[0].average)}%), ` +
          `«${sorted[sorted.length - 1].name}» esa qo'shimcha e'tiborga muhtoj (${Math.round(sorted[sorted.length - 1].average)}%).`
        );
      }
    }
    if (insights.length === 0) {
      insights.push("Hozircha barqaror natijalar kuzatilmoqda. O'quvchilarni muntazam rag'batlantirib turing.");
    }

    const sortedStudents = students
      .slice()
      .sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, none: 2 };
        const diff = riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
        if (diff !== 0) return diff;
        return (a.average ?? 101) - (b.average ?? 101);
      });

    res.json({
      period: { days, from: toDayKey(fromDate), to: todayKey },
      scope: scopePayload,
      summary: {
        studentsCount: students.length,
        average: overallAverage === null ? null : Math.round(overallAverage * 10) / 10,
        attendanceRate: overallAttendance === null ? null : Math.round(overallAttendance * 10) / 10,
        riskCount,
        trend: overallTrend,
        gradesCount: totalGrades
      },
      classes: classStats,
      subjects: subjectStats,
      trend: trendWeeks,
      students: sortedStudents,
      correlation: { value: correlationValue, label: correlationLabel },
      insights
    });
  } catch (error) {
    console.error('Pro analytics error:', error);
    res.status(500).json({ message: "Tahlil ma'lumotlarini yuklashda xatolik yuz berdi" });
  }
});

module.exports = router;
