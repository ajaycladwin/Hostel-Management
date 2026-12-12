const backupService = require('../services/backupService');
const BackupLog = require('../models/BackupLog');
const fs = require('fs');
const path = require('path');

// 1. Trigger Manual Database Backup (Admin only)
exports.triggerManualBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can trigger database backups' });
    }

    const backupLog = await backupService.createBackup({
      triggeredBy: req.user._id,
      triggerType: 'manual'
    });

    res.status(201).json({
      message: 'Database backup created successfully',
      backup: {
        backupId: backupLog.backupId,
        filename: backupLog.filename,
        fileSizeBytes: backupLog.fileSizeBytes,
        checksumSha256: backupLog.checksumSha256,
        totalDocuments: backupLog.totalDocuments,
        collections: backupLog.collections,
        status: backupLog.status,
        createdAt: backupLog.createdAt
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Backup creation failed', error: error.message });
  }
};

// 2. List all backups (Admin only)
exports.listBackups = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can view backup records' });
    }

    const backups = await backupService.listBackups();
    res.status(200).json(backups);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 3. Verify backup archive integrity (Admin only)
exports.verifyBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can verify backups' });
    }

    const verification = await backupService.verifyBackup(req.params.id);
    if (!verification.valid) {
      return res.status(400).json({ message: 'Backup integrity verification failed', verification });
    }

    res.status(200).json({
      message: 'Backup integrity verified successfully',
      verification
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 4. Restore backup into a separate test database (Admin only)
exports.restoreBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can restore database backups' });
    }

    const { targetDbName, dropExisting = true } = req.body;

    const restoreResult = await backupService.restoreBackup({
      backupId: req.params.id,
      targetDbName,
      dropExisting
    });

    res.status(200).json({
      message: 'Database backup restored into verification database successfully',
      result: restoreResult
    });
  } catch (error) {
    res.status(500).json({ message: 'Restoration failed', error: error.message });
  }
};

// 5. Delete backup record and file (Admin only)
exports.deleteBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can delete backups' });
    }

    const result = await backupService.deleteBackup(req.params.id);
    res.status(200).json({ message: 'Backup deleted successfully', result });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// 6. Download backup archive (Admin only, streaming attachment, never public URL)
exports.downloadBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can download backup archives' });
    }

    const log = await BackupLog.findOne({ backupId: req.params.id });
    if (!log) {
      return res.status(404).json({ message: 'Backup record not found' });
    }

    if (!fs.existsSync(log.filePath)) {
      return res.status(404).json({ message: 'Backup file missing from storage' });
    }

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${log.filename}"`);

    const stream = fs.createReadStream(log.filePath);
    stream.pipe(res);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

