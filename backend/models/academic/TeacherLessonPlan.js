const mongoose = require('mongoose');

// O'qituvchining aniq dars (slot) uchun dars rejasi.
// slotKey — jadval bo'yicha darsning barqaror kaliti (sana|sinf|fan|vaqt|dars).
// Dars boshqa kunga ko'chirilsa ham slotKey o'zgarmaydi, shu sababli reja
// avtomatik yangi sanaga birga ko'chadi.
const teacherLessonPlanSchema = new mongoose.Schema({
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  slotKey: {
    type: String,
    required: true,
    maxlength: 220
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true
  },
  className: {
    type: String,
    default: ''
  },
  subject: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subject',
    required: true
  },
  subjectName: {
    type: String,
    default: ''
  },
  // Dars haqiqatda o'tiladigan/o'tilgan sana (YYYY-MM-DD)
  date: {
    type: String,
    required: true
  },
  // Jadval bo'yicha rejalashtirilgan dastlabki sana
  originalDate: {
    type: String,
    default: ''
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
  // Majburiy: mavzu va dars rejasi
  topic: {
    type: String,
    required: true,
    trim: true,
    maxlength: 300
  },
  plan: {
    type: String,
    required: true,
    trim: true,
    maxlength: 4000
  },
  homework: {
    type: String,
    default: '',
    trim: true,
    maxlength: 500
  },
  isSubstitution: {
    type: Boolean,
    default: false
  }
}, { timestamps: true });

teacherLessonPlanSchema.index({ teacher: 1, slotKey: 1 }, { unique: true });
teacherLessonPlanSchema.index({ teacher: 1, date: 1 });

module.exports = mongoose.model('TeacherLessonPlan', teacherLessonPlanSchema);
