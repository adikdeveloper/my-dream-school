const mongoose = require('mongoose');

// O'qituvchi yuklagan o'quv materiallari (elektron kitob, video, hujjat).
// Fayl diskka saqlanadi (uploads/materials), MongoDBda esa metama'lumot.
const teacherMaterialSchema = new mongoose.Schema({
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  class: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    default: null,
    index: true
  },
  subject: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subject',
    default: null
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  description: {
    type: String,
    trim: true,
    default: '',
    maxlength: 1000
  },
  category: {
    type: String,
    enum: ['book', 'video', 'file'],
    default: 'file',
    index: true
  },
  originalName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 260
  },
  storedName: {
    type: String,
    required: true
  },
  fileUrl: {
    type: String,
    required: true
  },
  mimeType: {
    type: String,
    default: 'application/octet-stream'
  },
  size: {
    type: Number,
    default: 0
  }
}, { timestamps: true });

teacherMaterialSchema.index({ teacher: 1, createdAt: -1 });
teacherMaterialSchema.index({ class: 1, createdAt: -1 });

module.exports = mongoose.model('TeacherMaterial', teacherMaterialSchema);
