const backupService = require('../services/backupService');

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
    res.status(500).json({ message: error.message || 'Backup creation failed.' });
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
    console.error('[BackupController] Backup history load failed:', error.message);
    res.status(500).json({ message: 'Unable to load backup history.' });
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
    res.status(400).json({ message: error.message || 'Backup verification failed.' });
  }
};

// 4. Restore the selected archive over the active database after explicit confirmation.
exports.restoreBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can restore database backups' });
    }

    const restoreResult = await backupService.restoreBackup({
      backupId: req.params.id,
      confirmOverwrite: req.body?.confirmOverwrite
    });

    res.status(200).json({
      message: 'Database restored successfully. A pre-restore safety backup was created.',
      result: restoreResult
    });
  } catch (error) {
    console.error('[BackupController] Database restore failed:', error);
    const status = /invalid|confirmation|confirm|corrupt|checksum|unsupported|not found|format/i.test(error.message) ? 400 : 500;
    res.status(status).json({ message: error.message || 'Database restoration failed.' });
  }
};

// Restore to a validated, separate verification database without changing active records.
exports.restoreTestBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can restore backups' });
    }
    const result = await backupService.restoreBackupToDatabase({
      backupId: req.params.id,
      targetDbName: req.body?.targetDbName
    });
    res.status(200).json({ message: 'Verification restore completed.', result });
  } catch (error) {
    res.status(400).json({ message: error.message || 'Verification restore failed.' });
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
    res.status(400).json({ message: error.message || 'Backup deletion failed.' });
  }
};

// 6. Download backup archive (Admin only, streaming attachment, never public URL)
exports.downloadBackup = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can download backup archives' });
    }

    const download = await backupService.getDownloadInfo(req.params.id);
    if (!download) return res.status(404).json({ message: 'Backup file not found.' });

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${download.log.filename}"`);

    const stream = require('fs').createReadStream(download.filePath);
    stream.on('error', error => {
      console.error('[BackupController] Backup download failed:', error.message);
      if (!res.headersSent) res.status(500).json({ message: 'Backup download failed.' });
      else res.destroy(error);
    });
    stream.pipe(res);
  } catch (error) {
    res.status(400).json({ message: error.message || 'Backup download failed.' });
  }
};

