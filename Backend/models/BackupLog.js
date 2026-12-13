const mongoose = require('mongoose');

const collectionStatSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  documentCount: {
    type: Number,
    required: true,
    default: 0
  }
}, { _id: false });

const backupLogSchema = new mongoose.Schema({
  backupId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  filename: {
    type: String,
    required: true
  },
  filePath: {
    type: String,
    required: true
  },
  fileSizeBytes: {
    type: Number,
    default: 0
  },
  checksumSha256: {
    type: String,
    default: null
  },
  databaseName: {
    type: String,
    required: true
  },
  collections: [collectionStatSchema],
  totalDocuments: {
    type: Number,
    default: 0
  },
  status: {
    type: String,
    enum: ['in_progress', 'completed', 'failed'],
    default: 'in_progress'
  },
  error: {
    type: String,
    default: null
  },
  triggerType: {
    type: String,
    enum: ['manual', 'scheduled', 'pre_restore'],
    default: 'manual'
  },
  triggeredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  },
  retentionExpiresAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

backupLogSchema.index({ createdAt: -1 });
backupLogSchema.index({ status: 1 });

module.exports = mongoose.model('BackupLog', backupLogSchema);

