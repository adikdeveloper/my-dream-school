const mongoose = require('mongoose');

// O'qituvchining bir sinf bo'yicha oylik hisoboti:
// dars sanalari + mavzular, o'quvchilar natijalari va 3 bo'limli umumiy xulosa.
const reportLessonSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true
  },
  date: {
    type: String,
    required: true
  },
  weekday: {
    type: String,
    default: ''
  },
  periodIndex: {
    type: Number,
    default: 0
  },
  startTime: {
    type: String,
    default: ''
  },
  endTime: {
    type: String,
    default: ''
  },
  subjectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subject',
    default: null
  },
  subjectName: {
    type: String,
    default: ''
  },
  topic: {
    type: String,
    default: '',
    maxlength: 500
  },
  isSubstitution: {
    type: Boolean,
    default: false
  }
}, { _id: false });

const reportStudentSummarySchema = new mongoose.Schema({
  // 1. O'zlashtirgani — o'zlashtirgan mavzular va yutuqlar
  learned: { type: String, default: '', maxlength: 1000 },
  // 2. Qiynalayotgani — qiyinchilik tug'dirayotgan joylar
  struggling: { type: String, default: '', maxlength: 1000 },
  // 3. Tuzatilayotgani — ustida ishlanayotgan kamchiliklar
  correcting: { type: String, default: '', maxlength: 1000 }
}, { _id: false });

const reportStudentSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  firstName: {
    type: String,
    default: ''
  },
  lastName: {
    type: String,
    default: ''
  },
  studentId: {
    type: String,
    default: ''
  },
  results: [{
    lessonKey: {
      type: String,
      required: true
    },
    value: {
      type: String,
      default: '',
      maxlength: 30
    }
  }],
  monthlyResult: {
    type: String,
    default: '',
    maxlength: 100
  },
  summary: {
    type: reportStudentSummarySchema,
    default: () => ({})
  }
}, { _id: false });

const teacherMonthlyReportSchema = new mongoose.Schema({
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true,
    index: true
  },
  className: {
    type: String,
    default: ''
  },
  year: {
    type: Number,
    required: true,
    min: 2000,
    max: 2100
  },
  month: {
    type: Number,
    required: true,
    min: 1,
    max: 12
  },
  lessons: [reportLessonSchema],
  students: [reportStudentSchema],
  // Eski hisobotlar bilan moslik uchun saqlanadi (endi asosiy maydonlar
  // har bir o'quvchi yozuvidagi `students[].summary` ichida)
  summary: {
    learned: { type: String, default: '', maxlength: 4000 },
    struggling: { type: String, default: '', maxlength: 4000 },
    correcting: { type: String, default: '', maxlength: 4000 }
  },
  status: {
    type: String,
    enum: ['draft', 'submitted'],
    default: 'draft'
  },
  submittedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

// Bitta o'qituvchi, sinf, yil va oy uchun bitta hisobot
teacherMonthlyReportSchema.index(
  { teacher: 1, classId: 1, year: 1, month: 1 },
  { unique: true }
);

module.exports = mongoose.model('TeacherMonthlyReport', teacherMonthlyReportSchema);
