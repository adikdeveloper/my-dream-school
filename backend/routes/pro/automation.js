const express = require('express');
const Class = require('../../models/academic/Class');
const Assignment = require('../../models/academic/Assignment');
const Schedule = require('../../models/scheduling/Schedule');
const TeacherMonthlyReport = require('../../models/academic/TeacherMonthlyReport');
const { auth, authorize } = require('../../middleware/auth');
const { requirePro } = require('../../middleware/pro');
const { schoolNow } = require('../../services/dailyGrading');
const teacherReportsRouter = require('../academic/teacherReports');

const router = express.Router();

const DAY_MS = 86400000;
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const { buildReportData, getTeacherReportScope } = teacherReportsRouter;

const parsePeriodPart = (raw, fallback, min, max) => {
  if (raw === undefined || raw === null || raw === '') return { value: fallback };
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) return { error: true };
  return { value: num };
};

const getClassLabel = (cls) => {
  if (cls?.name) return cls.name;
  return [cls?.grade, cls?.section]
    .filter((value) => value !== undefined && value !== null && value !== '')
    .join('-') || 'Sinf';
};

const fullName = (user) => (
  [user?.lastName, user?.firstName].filter(Boolean).join(' ').trim() ||
  [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
  "O'quvchi"
);

const prevMonthOf = (year, month) => (
  month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
);

// GET /api/pro/automation/reminders — aqlli eslatmalar
router.get('/reminders', auth, authorize('teacher'), requirePro, async (req, res) => {
  try {
    const teacherId = req.user._id;
    const now = schoolNow();
    const [nowYear, nowMonth] = now.today.split('-').map(Number);
    const prev = prevMonthOf(nowYear, nowMonth);

    const [assignments, scope] = await Promise.all([
      Assignment.find({
        teacher: teacherId,
        status: 'active'
      })
        .select('title dueDate submissions class subject')
        .populate('class', 'name')
        .populate('subject', 'name')
        .lean(),
      getTeacherReportScope(teacherId)
    ]);

    const reminders = [];

    // 1. Tekshirilmagan topshiriqlar
    const ungraded = assignments
      .map((assignment) => {
        const pending = (assignment.submissions || []).filter((item) => item.status === 'submitted');
        return { assignment, pendingCount: pending.length };
      })
      .filter((item) => item.pendingCount > 0)
      .sort((a, b) => b.pendingCount - a.pendingCount);

    if (ungraded.length > 0) {
      const totalPending = ungraded.reduce((sum, item) => sum + item.pendingCount, 0);
      const first = ungraded[0].assignment;
      reminders.push({
        id: 'ungraded-assignments',
        type: 'warning',
        category: 'Vazifalar',
        title: `${totalPending} ta topshiriq tekshirilmagan`,
        detail: `${ungraded.length} ta vazifada o'quvchilar javob yuborgan, ammo hali baholanmagan. ` +
          `Eng ko'pi: «${first.title}» (${ungraded[0].pendingCount} ta).`,
        count: totalPending,
        link: '/teacher/assignments',
        actionLabel: 'Vazifalarni tekshirish'
      });
    }

    // 2. Muddati o'tgan faol topshiriqlar
    const overdue = assignments.filter((assignment) => (
      assignment.dueDate && new Date(assignment.dueDate).getTime() < Date.now()
    ));
    if (overdue.length > 0) {
      reminders.push({
        id: 'overdue-assignments',
        type: 'danger',
        category: 'Vazifalar',
        title: `${overdue.length} ta vazifaning muddati o'tdi`,
        detail: `Muddati o'tgan vazifalar: ${overdue.slice(0, 3).map((item) => `«${item.title}»`).join(', ')}` +
          `${overdue.length > 3 ? ' va boshqalar' : ''}. Ularni yopish yoki muddatini uzaytirishni ko'rib chiqing.`,
        count: overdue.length,
        link: '/teacher/assignments',
        actionLabel: 'Vazifalarni ko\'rish'
      });
    }

    // 3. Topshirilmagan oylik hisobotlar
    // teacher-reports/pending bilan bir xil mantiq: jadval bo'lmagan yoki
    // hisobot yaratilmagan sinf uchun o'tgan oy bo'yicha ortiqcha eslatma bermaymiz.
    if (scope.length > 0) {
      const classIds = scope.map((item) => item._id);
      const prevStartUTC = new Date(Date.UTC(prev.year, prev.month - 1, 1));
      const prevEndUTC = new Date(Date.UTC(prev.year, prev.month, 1));
      const [reports, scheduledClassIds] = await Promise.all([
        TeacherMonthlyReport.find({
          teacher: teacherId,
          classId: { $in: classIds },
          year: prev.year,
          month: prev.month
        })
          .select('classId status')
          .lean(),
        Schedule.distinct('classId', {
          classId: { $in: classIds },
          isActive: true,
          startDate: { $lt: prevEndUTC },
          endDate: { $gte: prevStartUTC }
        })
      ]);
      const reportByClass = new Map(reports.map((item) => [String(item.classId), item]));
      const scheduledClassSet = new Set(scheduledClassIds.map((id) => String(id)));
      const pendingPrev = [];
      for (const classScope of scope) {
        const classId = String(classScope._id);
        const report = reportByClass.get(classId);
        if (report?.status === 'submitted') continue;
        if (!report && !scheduledClassSet.has(classId)) continue;
        pendingPrev.push(getClassLabel(classScope));
      }
      pendingPrev.sort((a, b) => a.localeCompare(b, 'uz'));
      if (pendingPrev.length > 0) {
        reminders.push({
          id: 'pending-reports',
          type: 'warning',
          category: 'Hisobotlar',
          title: `${pendingPrev.length} ta sinf uchun o'tgan oy hisoboti topshirilmagan`,
          detail: `${pendingPrev.slice(0, 4).join(', ')}${pendingPrev.length > 4 ? ' va boshqalar' : ''} — ` +
            'o\'tgan oy hisobotini avtomatik to\'ldirib, tekshirib topshirishingiz mumkin.',
          count: pendingPrev.length,
          link: '/teacher/automation#auto-report',
          actionLabel: 'Avtomatik hisobot yaratish'
        });
      }
    }

    // 4. Pro tarif muddati yaqinlashmoqda
    if (req.user.planExpiresAt) {
      const expiry = new Date(req.user.planExpiresAt);
      const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / DAY_MS);
      if (Number.isFinite(daysLeft) && daysLeft >= 0 && daysLeft <= 7) {
        reminders.push({
          id: 'plan-expiry',
          type: daysLeft <= 2 ? 'danger' : 'info',
          category: 'Tarif',
          title: daysLeft === 0
            ? 'Pro tarif muddati bugun tugaydi'
            : `Pro tarif muddati ${daysLeft} kundan keyin tugaydi`,
          detail: "Pro imkoniyatlarni uzluksiz ishlatish uchun Tariflar bo'limida yangi ariza qoldiring.",
          count: 1,
          link: '/teacher/tariffs',
          actionLabel: 'Tariflarni ko\'rish'
        });
      }
    }

    const urgentCount = reminders.filter((item) => item.type === 'danger').length;
    res.json({
      reminders,
      counts: { total: reminders.length, urgent: urgentCount },
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Pro automation reminders error:', error);
    res.status(500).json({ message: "Eslatmalarni yuklashda xatolik yuz berdi" });
  }
});

// GET /api/pro/automation/reports/status?year=&month= — hisobotlar holati
router.get('/reports/status', auth, authorize('teacher'), requirePro, async (req, res) => {
  try {
    const now = schoolNow();
    const [nowYear, nowMonth] = now.today.split('-').map(Number);
    const yearParsed = parsePeriodPart(req.query.year, nowYear, 2000, 2100);
    const monthParsed = parsePeriodPart(req.query.month, nowMonth, 1, 12);
    if (yearParsed.error || monthParsed.error) {
      return res.status(400).json({ message: "Yil yoki oy noto'g'ri" });
    }
    const year = yearParsed.value;
    const month = monthParsed.value;
    const scope = await getTeacherReportScope(req.user._id);
    const classIds = scope.map((item) => item._id);
    const reports = await TeacherMonthlyReport.find({
      teacher: req.user._id,
      classId: { $in: classIds },
      year,
      month
    }).select('classId status updatedAt submittedAt').lean();
    const reportByClass = new Map(reports.map((item) => [String(item.classId), item]));
    res.json({
      year,
      month,
      classes: scope.map((item) => {
        const report = reportByClass.get(String(item._id));
        return {
          _id: String(item._id),
          name: getClassLabel(item),
          status: report?.status || 'none',
          updatedAt: report?.updatedAt || null,
          submittedAt: report?.submittedAt || null
        };
      }).sort((a, b) => a.name.localeCompare(b.name, 'uz'))
    });
  } catch (error) {
    console.error('Pro automation report status error:', error);
    res.status(500).json({ message: "Hisobotlar holatini yuklashda xatolik yuz berdi" });
  }
});

const resultValuesOf = (student) => {
  const results = student?.results || {};
  const entries = Array.isArray(results)
    ? results.map((item) => item.value)
    : Object.values(results);
  const numbers = entries
    .map((value) => String(value ?? '').trim().replace(',', '.'))
    .filter((text) => text !== '')
    .map((text) => Number(text))
    .filter((value) => Number.isFinite(value));
  if (numbers.length === 0) return { average: null, max: null, count: 0 };
  const average = numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  return { average, max: Math.max(...numbers), count: numbers.length };
};

const buildStudentAutoSummary = (student) => {
  const { average, max, count } = resultValuesOf(student);
  const current = student.summary || {};
  const isFiveScale = max !== null && max <= 5;
  const goodThreshold = isFiveScale ? 4.2 : 80;
  const midThreshold = isFiveScale ? 3.3 : 60;
  const lowThreshold = isFiveScale ? 2.5 : 45;

  let learned = current.learned || '';
  let struggling = current.struggling || '';
  let correcting = current.correcting || '';
  let monthlyResult = student.monthlyResult || '';

  if (!monthlyResult && average !== null) {
    monthlyResult = isFiveScale
      ? `${Math.round(average * 10) / 10}`
      : `${Math.round(average)}%`;
  }

  if (!learned) {
    if (average === null) {
      learned = "Darslarda ishtirok etdi, natijalar bo'yicha ma'lumot hozircha to'liq emas.";
    } else if (average >= goodThreshold) {
      learned = "Dars mavzularini yaxshi o'zlashtirdi, topshiriqlarni muntazam bajardi va faol qatnashdi.";
    } else if (average >= midThreshold) {
      learned = "Asosiy mavzularni o'zlashtirdi, ayrim mavzularda qo'shimcha mashq va takrorlash kerak.";
    } else {
      learned = "Mavzularni o'zlashtirishda qiyinchiliklar bor, qo'shimcha yordam va tushuntirish talab etiladi.";
    }
  }

  if (!struggling) {
    if (average === null) {
      struggling = '';
    } else if (average < lowThreshold) {
      struggling = "Asosiy tushunchalarni o'zlashtirish qiyin kechmoqda, mavzularni boshidan takrorlash zarur.";
    } else if (average < goodThreshold) {
      struggling = "Murakkab va amaliy topshiriqlarda xatolar uchraydi, mustahkamlash kerak.";
    } else {
      struggling = '';
    }
  }

  if (!correcting) {
    if (average === null) {
      correcting = '';
    } else if (average < midThreshold) {
      correcting = "Uyga vazifalarni muntazam bajarish, qo'shimcha mashqlar va individual yondashuv orqali kamchiliklarni tuzatish.";
    } else if (average < goodThreshold) {
      correcting = "Qo'shimcha amaliy mashqlar va mavzuni qayta takrorlash orqali bilimni mustahkamlash.";
    } else {
      correcting = "Muntazam takrorlash va mustaqil ishlar orqali yutuqlarni saqlab borish.";
    }
  }

  return {
    ...student,
    monthlyResult,
    summary: { learned, struggling, correcting },
    autoSummary: { average, count }
  };
};

const buildAutoReportPayload = (data) => {
  const lessons = (data.lessons || []).map((lesson) => ({
    ...lesson,
    topic: lesson.topic || (lesson.subjectName ? `${lesson.subjectName} bo'yicha dars` : 'Dars mavzusi')
  }));
  const lessonKeys = new Set(lessons.map((lesson) => lesson.key).filter(Boolean));

  // buildReportData natijalar xaritasini (lessonKey -> value) qaytaradi,
  // bazada esa ular {lessonKey, value} massivi ko'rinishida saqlanadi.
  const toStoredResults = (rawResults) => {
    if (Array.isArray(rawResults)) return rawResults;
    if (!rawResults || typeof rawResults !== 'object') return [];
    return Object.entries(rawResults)
      .filter(([lessonKey]) => lessonKeys.has(lessonKey))
      .map(([lessonKey, value]) => ({
        lessonKey,
        value: value === null || value === undefined ? '' : String(value).slice(0, 30)
      }));
  };

  let numericTotal = 0;
  let numericCount = 0;
  let maxValue = null;

  const students = (data.students || []).map((student) => {
    const enhanced = buildStudentAutoSummary(student);
    if (enhanced.autoSummary.average !== null) {
      numericTotal += enhanced.autoSummary.average;
      numericCount += 1;
      if (maxValue === null || enhanced.autoSummary.max > maxValue) maxValue = enhanced.autoSummary.max;
    }
    return {
      student: student.student,
      firstName: student.firstName || '',
      lastName: student.lastName || '',
      studentId: student.studentId || '',
      results: toStoredResults(student.results),
      monthlyResult: enhanced.monthlyResult,
      summary: enhanced.summary
    };
  });

  const avg = numericCount > 0 ? numericTotal / numericCount : null;
  const isFiveScale = maxValue !== null && maxValue <= 5;
  const globalSummary = data.summary || {};
  const fillGlobal = (value) => {
    if (value && String(value).trim()) return value;
    if (avg === null) return "O'quv natijalari bo'yicha ma'lumot hozircha to'liq emas.";
    if (avg >= (isFiveScale ? 4.2 : 80)) {
      return "Sinf o'quvchilari mavzularni yaxshi o'zlashtirdi, darslarda faol qatnashdi va topshiriqlarni muntazam bajardi.";
    }
    if (avg >= (isFiveScale ? 3.3 : 60)) {
      return "Sinf o'quvchilari asosiy mavzularni o'zlashtirdi, ayrim yo'nalishlarda qo'shimcha mashq va takrorlash talab etiladi.";
    }
    return "Sinfda o'zlashtirish darajasi pastroq. Qiyin mavzularni qayta ko'rib chiqish va qo'shimcha mashg'ulotlar tashkil etish tavsiya etiladi.";
  };

  const summary = {
    learned: fillGlobal(globalSummary.learned),
    struggling: globalSummary.struggling || (avg !== null && avg < (isFiveScale ? 3.3 : 60)
      ? "Bir qator o'quvchilarda asosiy mavzularni o'zlashtirish qiyin kechmoqda."
      : ''),
    correcting: globalSummary.correcting || "Muntazam uy vazifalari, qo'shimcha mashqlar va individual yondashuv orqali kamchiliklarni bartaraf etish."
  };

  return { lessons, students, summary, average: avg === null ? null : Math.round(avg * 10) / 10 };
};

// POST /api/pro/automation/auto-report { year, month, classId? }
router.post('/auto-report', auth, authorize('teacher'), requirePro, async (req, res) => {
  try {
    const now = schoolNow();
    const [nowYear, nowMonth] = now.today.split('-').map(Number);
    const prev = prevMonthOf(nowYear, nowMonth);
    const yearParsed = parsePeriodPart(req.body?.year, prev.year, 2000, 2100);
    const monthParsed = parsePeriodPart(req.body?.month, prev.month, 1, 12);
    if (yearParsed.error || monthParsed.error) {
      return res.status(400).json({ message: "Yil yoki oy noto'g'ri" });
    }
    const year = yearParsed.value;
    const month = monthParsed.value;
    const classIdFilter = String(req.body?.classId || '').trim().toLowerCase();
    if (classIdFilter && !OBJECT_ID_RE.test(classIdFilter)) {
      return res.status(400).json({ message: "Sinf ID noto'g'ri" });
    }

    const scope = await getTeacherReportScope(req.user._id);
    const targets = classIdFilter
      ? scope.filter((item) => String(item._id) === classIdFilter)
      : scope;
    if (classIdFilter && targets.length === 0) {
      return res.status(403).json({ message: "Bu sinf bo'yicha hisobot yaratish huquqingiz yo'q" });
    }
    if (targets.length === 0) {
      return res.json({ message: "Hisobot yaratish uchun sinflar topilmadi", generated: [], skipped: [], year, month });
    }

    const generated = [];
    const skipped = [];

    for (const classScope of targets) {
      const classId = classScope._id;
      const existing = await TeacherMonthlyReport.findOne({
        teacher: req.user._id,
        classId,
        year,
        month
      }).select('status').lean();
      if (existing?.status === 'submitted') {
        skipped.push({ classId: String(classId), name: getClassLabel(classScope), reason: 'Tasdiqlangan hisobot o\'zgartirilmaydi' });
        continue;
      }

      const classDoc = await Class.findById(classId).select('name grade section students').lean();
      if (!classDoc) continue;

      const data = await buildReportData({
        teacher: req.user,
        classDoc,
        classScope,
        year,
        month
      });
      const payload = buildAutoReportPayload(data);

      if (payload.lessons.length === 0) {
        skipped.push({ classId: String(classId), name: getClassLabel(classDoc), reason: "Bu oy uchun darslar topilmadi" });
        continue;
      }

      await TeacherMonthlyReport.findOneAndUpdate(
        { teacher: req.user._id, classId, year, month },
        {
          $set: {
            teacher: req.user._id,
            classId,
            className: getClassLabel(classDoc),
            year,
            month,
            lessons: payload.lessons,
            students: payload.students,
            summary: payload.summary,
            status: 'draft',
            submittedAt: null
          }
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
      );

      generated.push({
        classId: String(classId),
        name: getClassLabel(classDoc),
        lessonsCount: payload.lessons.length,
        studentsCount: payload.students.length,
        average: payload.average
      });
    }

    res.json({
      message: generated.length > 0
        ? `${generated.length} ta sinf uchun hisobot avtomatik to'ldirildi. Ko'rib chiqib, «Hisobotlar» bo'limida topshirishingiz mumkin.`
        : "Yangi hisobot yaratilmadi.",
      year,
      month,
      generated,
      skipped
    });
  } catch (error) {
    console.error('Pro auto report error:', error);
    res.status(500).json({ message: "Avtomatik hisobot yaratishda xatolik yuz berdi" });
  }
});

module.exports = router;
