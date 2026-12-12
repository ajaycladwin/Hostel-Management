const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const mongoose = require('mongoose');
const BackupLog = require('../models/BackupLog');

// Base backup directory (outside web root)
const BACKUP_DIR = process.env.BACKUP_DIR 
  ? path.resolve(process.env.BACKUP_DIR) 
  : path.join(__dirname, '..', 'backups');

// Ensure backup directory exists
function ensureBackupDir() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
  return BACKUP_DIR;
}

/**
 * Standard collection list for Hostel Management
 */
const MANAGED_COLLECTIONS = [
  'users',
  'residents',
  'rooms',
  'maintenances',
  'bills',
  'payments',
  'paymentplans',
  'notifications',
  'expenses',
  'roomhistories'
];

/**
 * Helper to serialize MongoDB documents preserving ObjectIds, Dates, and nested types
 */
function serializeDocument(doc) {
  return JSON.parse(JSON.stringify(doc, (key, value) => {
    if (value instanceof Date) {
      return { $date: value.toISOString() };
    }
    return value;
  }));
}

/**
 * Helper to deserialize documents restoring ObjectIds and Dates
 */
function deserializeDocument(doc) {
  if (!doc || typeof doc !== 'object') return doc;

  if (Array.isArray(doc)) {
    return doc.map(deserializeDocument);
  }

  const restored = {};
  for (const [key, value] of Object.entries(doc)) {
    if (value && typeof value === 'object') {
      if (value.$date) {
        restored[key] = new Date(value.$date);
      } else if (value.$oid) {
        restored[key] = new mongoose.Types.ObjectId(value.$oid);
      } else {
        restored[key] = deserializeDocument(value);
      }
    } else if (key === '_id' && typeof value === 'string' && mongoose.Types.ObjectId.isValid(value)) {
      restored[key] = new mongoose.Types.ObjectId(value);
    } else {
      restored[key] = value;
    }
  }
  return restored;
}

/**
 * Compute SHA-256 hash of a file or buffer
 */
function computeChecksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * 1. Create a full database backup
 * @param {Object} options
 * @param {ObjectId} [options.triggeredBy] - User ID of administrator who triggered the backup
 * @param {string} [options.triggerType='manual'] - 'manual' | 'scheduled'
 * @returns {Promise<Object>} BackupLog document
 */
async function createBackup(options = {}) {
  const { triggeredBy = null, triggerType = 'manual' } = options;
  const dir = ensureBackupDir();

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database is not connected. Cannot perform backup.');
  }

  const dbName = db.databaseName || 'hostelpro';
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupId = `backup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const filename = `${dbName}_backup_${timestamp}.json.gz`;
  const filePath = path.join(dir, filename);

  // Initialize backup log
  const backupLog = new BackupLog({
    backupId,
    filename,
    filePath,
    databaseName: dbName,
    triggerType,
    triggeredBy,
    status: 'in_progress',
    collections: [],
    totalDocuments: 0
  });
  await backupLog.save();

  try {
    // 1. Discover all database collections
    const dbCollections = await db.listCollections().toArray();
    const existingCollectionNames = dbCollections.map(c => c.name);

    // Target all managed collections plus any other application collections
    const collectionsToBackup = Array.from(new Set([
      ...MANAGED_COLLECTIONS.filter(name => existingCollectionNames.includes(name)),
      ...existingCollectionNames.filter(name => !name.startsWith('system.') && name !== 'backuplogs')
    ]));

    const archiveData = {
      manifest: {
        version: '1.0.0',
        backupId,
        createdAt: new Date().toISOString(),
        database: dbName,
        totalCollections: collectionsToBackup.length,
        collections: []
      },
      collections: {}
    };

    let totalDocs = 0;
    const collectionStats = [];

    // 2. Extract each collection's documents
    for (const colName of collectionsToBackup) {
      const col = db.collection(colName);
      const docs = await col.find({}).toArray();
      const count = docs.length;

      totalDocs += count;
      collectionStats.push({ name: colName, documentCount: count });
      archiveData.manifest.collections.push({ name: colName, count });
      archiveData.collections[colName] = docs.map(serializeDocument);
    }

    archiveData.manifest.totalDocuments = totalDocs;

    // 3. Compress data bundle with gzip
    const rawJson = JSON.stringify(archiveData);
    const compressedBuffer = zlib.gzipSync(Buffer.from(rawJson, 'utf-8'), { level: 9 });

    // 4. Compute SHA-256 Checksum
    const checksum = computeChecksum(compressedBuffer);

    // 5. Write to secure storage
    fs.writeFileSync(filePath, compressedBuffer);

    const stats = fs.statSync(filePath);
    const retentionDays = parseInt(process.env.BACKUP_RETENTION_DAYS, 10) || 7;
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);

    // 6. Complete backup log
    backupLog.status = 'completed';
    backupLog.fileSizeBytes = stats.size;
    backupLog.checksumSha256 = checksum;
    backupLog.collections = collectionStats;
    backupLog.totalDocuments = totalDocs;
    backupLog.completedAt = new Date();
    backupLog.retentionExpiresAt = expiresAt;
    await backupLog.save();

    // 7. Apply retention policy asynchronously
    applyRetentionPolicy().catch(err => {
      console.error('[BackupService] Error applying retention cleanup:', err.message);
    });

    return backupLog;
  } catch (error) {
    backupLog.status = 'failed';
    backupLog.error = error.message;
    await backupLog.save();
    throw error;
  }
}

/**
 * 2. Verify backup archive integrity
 * @param {string} backupId
 * @returns {Promise<Object>} Verification details
 */
async function verifyBackup(backupId) {
  const log = await BackupLog.findOne({ backupId });
  if (!log) {
    throw new Error(`Backup record not found: ${backupId}`);
  }

  if (!fs.existsSync(log.filePath)) {
    throw new Error(`Backup archive file is missing from storage: ${log.filename}`);
  }

  const fileBuffer = fs.readFileSync(log.filePath);
  const actualChecksum = computeChecksum(fileBuffer);

  if (log.checksumSha256 && actualChecksum !== log.checksumSha256) {
    return {
      valid: false,
      error: 'Integrity check failed: Checksum mismatch. The backup file may be corrupted or altered.',
      expectedChecksum: log.checksumSha256,
      actualChecksum
    };
  }

  try {
    const decompressed = zlib.gunzipSync(fileBuffer);
    const parsed = JSON.parse(decompressed.toString('utf-8'));

    if (!parsed.manifest || !parsed.collections) {
      return {
        valid: false,
        error: 'Invalid archive structure: Missing manifest or collections payload.'
      };
    }

    return {
      valid: true,
      backupId: log.backupId,
      filename: log.filename,
      databaseName: log.databaseName,
      checksumSha256: actualChecksum,
      totalCollections: parsed.manifest.totalCollections,
      totalDocuments: parsed.manifest.totalDocuments,
      collections: parsed.manifest.collections,
      fileSizeBytes: fileBuffer.length,
      createdAt: log.createdAt
    };
  } catch (parseError) {
    return {
      valid: false,
      error: `Decompression or parsing failed: ${parseError.message}`
    };
  }
}

/**
 * 3. Restore backup into a separate database for verification
 * NEVER overwrites production database by default.
 * @param {Object} options
 * @param {string} options.backupId - The backup ID to restore
 * @param {string} [options.targetDbName] - The separate target database name (default: hostelpro_restore_test)
 * @param {boolean} [options.dropExisting=true] - Clean restore into target database
 * @returns {Promise<Object>} Restoration summary
 */
async function restoreBackup(options = {}) {
  const { backupId, dropExisting = true } = options;

  const currentDbName = mongoose.connection.db ? mongoose.connection.db.databaseName : 'hostelpro';
  const targetDbName = options.targetDbName || process.env.BACKUP_TARGET_VERIFY_DB || `${currentDbName}_restore_test`;

  // SAFETY GUARD: Do not allow restoring into production DB without explicit safety overrides
  if (targetDbName === currentDbName) {
    throw new Error(`Safety violation: Refusing to restore over the active production database "${currentDbName}". Always restore to a separate test database.`);
  }

  const log = await BackupLog.findOne({ backupId });
  if (!log) {
    throw new Error(`Backup record not found: ${backupId}`);
  }

  if (!fs.existsSync(log.filePath)) {
    throw new Error(`Backup file missing from storage: ${log.filename}`);
  }

  // Verify integrity before restoring
  const verification = await verifyBackup(backupId);
  if (!verification.valid) {
    throw new Error(`Cannot restore corrupted backup: ${verification.error}`);
  }

  const fileBuffer = fs.readFileSync(log.filePath);
  const decompressed = zlib.gunzipSync(fileBuffer);
  const archiveData = JSON.parse(decompressed.toString('utf-8'));

  // Use MongoDB driver to access the target test database
  const client = mongoose.connection.getClient();
  const targetDb = client.db(targetDbName);

  const restoredStats = [];
  let totalRestored = 0;

  for (const [colName, docsArray] of Object.entries(archiveData.collections)) {
    const targetCol = targetDb.collection(colName);

    if (dropExisting) {
      try {
        await targetCol.drop();
      } catch (e) {
        // Drop fails if collection does not exist yet; safe to ignore
      }
    }

    if (Array.isArray(docsArray) && docsArray.length > 0) {
      const deserializedDocs = docsArray.map(deserializeDocument);
      await targetCol.insertMany(deserializedDocs);
      restoredStats.push({ name: colName, restoredCount: deserializedDocs.length });
      totalRestored += deserializedDocs.length;
    } else {
      restoredStats.push({ name: colName, restoredCount: 0 });
    }
  }

  return {
    success: true,
    backupId,
    sourceDatabase: log.databaseName,
    targetDatabase: targetDbName,
    totalRestored,
    collectionsRestored: restoredStats,
    restoredAt: new Date().toISOString()
  };
}

/**
 * 4. Apply retention policy
 * Safely removes expired backups while ALWAYS preserving the latest valid backup.
 * @returns {Promise<Object>} Cleaned up count
 */
async function applyRetentionPolicy() {
  const dir = ensureBackupDir();
  const retentionDays = parseInt(process.env.BACKUP_RETENTION_DAYS, 10) || 7;
  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  // Get all completed backups sorted by creation date descending (newest first)
  const completedBackups = await BackupLog.find({ status: 'completed' }).sort({ createdAt: -1 });

  // CRITICAL SAFETY RULE: Never delete if there's only 1 valid backup, and never delete the newest backup
  if (completedBackups.length <= 1) {
    return { cleanedCount: 0, message: 'Preserved latest valid backup. No backups deleted.' };
  }

  const latestBackupId = completedBackups[0].backupId;
  let cleanedCount = 0;

  for (let i = 1; i < completedBackups.length; i++) {
    const b = completedBackups[i];

    // Safety: Skip newest backup unconditionally
    if (b.backupId === latestBackupId) continue;

    const isExpired = b.createdAt < cutoffDate;
    if (isExpired) {
      // Remove file from disk
      if (fs.existsSync(b.filePath)) {
        try {
          fs.unlinkSync(b.filePath);
        } catch (unlinkErr) {
          console.error(`[BackupService] Failed to unlink ${b.filePath}:`, unlinkErr.message);
        }
      }

      // Remove log entry or mark deleted
      await BackupLog.findByIdAndDelete(b._id);
      cleanedCount++;
    }
  }

  return { cleanedCount, cutoffDate: cutoffDate.toISOString() };
}

/**
 * 5. List all backups with safe metadata (no sensitive credentials/paths exposed)
 */
async function listBackups() {
  const logs = await BackupLog.find()
    .populate('triggeredBy', 'name email role')
    .sort({ createdAt: -1 });

  return logs.map(l => ({
    id: l._id,
    backupId: l.backupId,
    filename: l.filename,
    fileSizeBytes: l.fileSizeBytes,
    fileSizeFormatted: l.fileSizeBytes ? `${(l.fileSizeBytes / 1024).toFixed(1)} KB` : '0 KB',
    checksumSha256: l.checksumSha256,
    databaseName: l.databaseName,
    collections: l.collections,
    totalDocuments: l.totalDocuments,
    status: l.status,
    error: l.error,
    triggerType: l.triggerType,
    triggeredBy: l.triggeredBy ? { name: l.triggeredBy.name, email: l.triggeredBy.email } : null,
    createdAt: l.createdAt,
    completedAt: l.completedAt,
    retentionExpiresAt: l.retentionExpiresAt
  }));
}

/**
 * 6. Delete a specific backup
 */
async function deleteBackup(backupId) {
  const log = await BackupLog.findOne({ backupId });
  if (!log) {
    throw new Error(`Backup not found: ${backupId}`);
  }

  // Safety: Prevent deleting the ONLY remaining completed backup
  const completedCount = await BackupLog.countDocuments({ status: 'completed' });
  if (log.status === 'completed' && completedCount <= 1) {
    throw new Error('Safety guard: Cannot delete the only remaining valid backup.');
  }

  if (fs.existsSync(log.filePath)) {
    try {
      fs.unlinkSync(log.filePath);
    } catch (e) {
      console.warn(`[BackupService] Could not unlink ${log.filePath}:`, e.message);
    }
  }

  await BackupLog.findByIdAndDelete(log._id);
  return { success: true, backupId };
}

let scheduledBackupTimer = null;

/**
 * 7. Start periodic scheduled backups when BACKUP_SCHEDULE_ENABLED=true
 * Runs once every 24 hours (or configurable interval via BACKUP_INTERVAL_HOURS)
 */
function startScheduledBackups() {
  if (process.env.BACKUP_SCHEDULE_ENABLED !== 'true') {
    return null;
  }
  if (scheduledBackupTimer) {
    return scheduledBackupTimer;
  }

  const intervalHours = Math.max(1, parseInt(process.env.BACKUP_INTERVAL_HOURS, 10) || 24);
  const intervalMs = intervalHours * 60 * 60 * 1000;

  scheduledBackupTimer = setInterval(async () => {
    try {
      await createBackup({ triggerType: 'scheduled' });
    } catch (err) {
      console.error('[BackupService] Scheduled backup failed:', err.message);
    }
  }, intervalMs);

  if (scheduledBackupTimer.unref) {
    scheduledBackupTimer.unref();
  }
  console.log(`[BackupService] Scheduled backups enabled (every ${intervalHours}h).`);
  return scheduledBackupTimer;
}

module.exports = {
  createBackup,
  verifyBackup,
  restoreBackup,
  applyRetentionPolicy,
  listBackups,
  deleteBackup,
  startScheduledBackups,
  getBackupDir: () => BACKUP_DIR,
  MANAGED_COLLECTIONS
};

