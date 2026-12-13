const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const mongoose = require('mongoose');
const BackupLog = require('../models/BackupLog');

const BSON = mongoose.mongo.BSON;
const ARCHIVE_VERSION = 2;
const ARCHIVE_FORMAT = 'hostel-mongodb-bson';
const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups'));
const BACKUP_LOG_COLLECTION = BackupLog.collection.collectionName;
const DB_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,63}$/;
const BACKUP_ID_PATTERN = /^backup_[0-9]+_[a-f0-9]{8}$/i;
const MANAGED_COLLECTIONS = [
  'users', 'residents', 'rooms', 'maintenances', 'bills', 'payments',
  'paymentplans', 'notifications', 'expenses', 'roomhistories'
];

function ensureBackupDir() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(BACKUP_DIR, 0o700); } catch (_) { /* Windows does not support POSIX modes. */ }
  return BACKUP_DIR;
}

function validateBackupId(backupId) {
  if (typeof backupId !== 'string' || !BACKUP_ID_PATTERN.test(backupId)) {
    throw new Error('Invalid backup ID.');
  }
}

function getBackupPath(log) {
  if (!log || typeof log.filename !== 'string' || path.basename(log.filename) !== log.filename || !/^[a-zA-Z0-9._-]+\.json\.gz$/.test(log.filename)) {
    throw new Error('Invalid backup filename in metadata.');
  }
  const resolved = path.resolve(BACKUP_DIR, log.filename);
  if (path.dirname(resolved) !== BACKUP_DIR) throw new Error('Backup path is outside the configured storage directory.');
  return resolved;
}

function checksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function stripIndexMetadata(index) {
  const { ns, v, background, ready, buildUUID, ...options } = index;
  return options;
}

function restoreLegacyJsonTypes(value, key = '') {
  if (Array.isArray(value)) return value.map(item => restoreLegacyJsonTypes(item, key));
  if (!value || typeof value !== 'object') {
    if (typeof value !== 'string') return value;
    if ((key === '_id' || key.endsWith('Id') || ['resident', 'room', 'bill', 'user', 'createdBy', 'performedBy', 'payment', 'previousRoom', 'newRoom'].includes(key)) && /^[a-f0-9]{24}$/i.test(value)) {
      return new mongoose.Types.ObjectId(value);
    }
    if (/(?:At|Date|^date$|^timestamp$)$/.test(key) && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return value;
  }
  const restored = {};
  for (const [childKey, childValue] of Object.entries(value)) restored[childKey] = restoreLegacyJsonTypes(childValue, childKey);
  return restored;
}

function normalizeLegacyArchive(archive) {
  if (archive?.manifest?.version !== '1.0.0' || !Array.isArray(archive.manifest.collections) || !archive.collections || typeof archive.collections !== 'object') {
    throw new Error('Unsupported or invalid backup archive format.');
  }
  const manifestCollections = [];
  const collections = {};
  let totalDocuments = 0;
  const names = new Set();
  for (const entry of archive.manifest.collections) {
    if (!entry || typeof entry.name !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(entry.name) || entry.name === BACKUP_LOG_COLLECTION || names.has(entry.name)) {
      throw new Error('Invalid collection entry in legacy backup manifest.');
    }
    names.add(entry.name);
    const documents = archive.collections[entry.name];
    if (!Array.isArray(documents) || (Number.isInteger(entry.count) && entry.count !== documents.length)) {
      throw new Error(`Invalid legacy records for collection ${entry.name}.`);
    }
    collections[entry.name] = {
      documents: documents.map(document => BSON.serialize(restoreLegacyJsonTypes(document)).toString('base64')),
      indexes: []
    };
    manifestCollections.push({ name: entry.name, count: documents.length });
    totalDocuments += documents.length;
  }
  return {
    manifest: {
      ...archive.manifest,
      format: ARCHIVE_FORMAT,
      version: ARCHIVE_VERSION,
      totalCollections: manifestCollections.length,
      totalDocuments,
      collections: manifestCollections,
      legacyFormat: true
    },
    collections
  };
}

function decodeArchive(buffer) {
  const json = zlib.gunzipSync(buffer, { maxOutputLength: 1024 * 1024 * 1024 }).toString('utf8');
  let archive = JSON.parse(json);
  if (archive?.manifest?.version === '1.0.0' && !archive.manifest.format) archive = normalizeLegacyArchive(archive);
  if (!archive?.manifest || !archive?.collections || archive.manifest.format !== ARCHIVE_FORMAT || archive.manifest.version !== ARCHIVE_VERSION) {
    throw new Error('Unsupported or invalid backup archive format.');
  }
  if (!Array.isArray(archive.manifest.collections) || !Number.isInteger(archive.manifest.totalDocuments)) {
    throw new Error('Invalid backup manifest.');
  }
  const names = new Set();
  let total = 0;
  for (const entry of archive.manifest.collections) {
    if (!entry || typeof entry.name !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(entry.name) || entry.name.startsWith('system.') || entry.name === BACKUP_LOG_COLLECTION || names.has(entry.name)) {
      throw new Error('Invalid collection entry in backup manifest.');
    }
    names.add(entry.name);
    const data = archive.collections[entry.name];
    if (!data || !Array.isArray(data.documents) || !Array.isArray(data.indexes) || entry.count !== data.documents.length) {
      throw new Error(`Invalid document or index data for collection ${entry.name}.`);
    }
    for (const encoded of data.documents) {
      if (typeof encoded !== 'string' || !encoded.length) throw new Error(`Invalid BSON record in collection ${entry.name}.`);
      const bsonBytes = Buffer.from(encoded, 'base64');
      if (bsonBytes.toString('base64') !== encoded) throw new Error(`Invalid BSON encoding in collection ${entry.name}.`);
      const document = BSON.deserialize(bsonBytes);
      if (!document || typeof document !== 'object' || Array.isArray(document)) throw new Error(`Invalid BSON document in collection ${entry.name}.`);
    }
    for (const index of data.indexes) {
      if (!index || typeof index.name !== 'string' || !index.key || typeof index.key !== 'object') throw new Error(`Invalid index definition in collection ${entry.name}.`);
    }
    total += entry.count;
  }
  if (total !== archive.manifest.totalDocuments || names.size !== archive.manifest.totalCollections) {
    throw new Error('Backup manifest totals do not match the archive contents.');
  }
  return archive;
}

async function getArchive(backupId) {
  validateBackupId(backupId);
  const log = await BackupLog.findOne({ backupId, status: 'completed' });
  if (!log) throw new Error('Completed backup record not found.');
  const filePath = getBackupPath(log);
  const buffer = await fs.promises.readFile(filePath);
  const actualChecksum = checksum(buffer);
  if (log.checksumSha256 && actualChecksum !== log.checksumSha256) throw new Error('Backup checksum mismatch. The archive may be corrupted or altered.');
  return { log, filePath, buffer, archive: decodeArchive(buffer), actualChecksum };
}

async function createBackup({ triggeredBy = null, triggerType = 'manual' } = {}) {
  if (!mongoose.connection.db) throw new Error('Database is not connected. Cannot perform backup.');
  if (!['manual', 'scheduled', 'pre_restore'].includes(triggerType)) throw new Error('Invalid backup trigger type.');
  const dir = ensureBackupDir();
  const db = mongoose.connection.db;
  const dbName = db.databaseName;
  const backupId = `backup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const safeDbName = dbName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 63) || 'database';
  const filename = `${safeDbName}_backup_${new Date().toISOString().replace(/[:.]/g, '-')}_${backupId.slice(-8)}.json.gz`;
  const filePath = path.join(dir, filename);
  const temporaryPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const backupLog = await BackupLog.create({
    backupId, filename, filePath, databaseName: dbName, triggerType, triggeredBy,
    status: 'in_progress', collections: [], totalDocuments: 0
  });

  try {
    const listed = await db.listCollections({}, { nameOnly: false }).toArray();
    const collectionNames = listed
      .filter(item => item.type === 'collection' && !item.name.startsWith('system.') && item.name !== BACKUP_LOG_COLLECTION)
      .map(item => item.name)
      .sort((a, b) => {
        const ai = MANAGED_COLLECTIONS.indexOf(a); const bi = MANAGED_COLLECTIONS.indexOf(b);
        if (ai >= 0 || bi >= 0) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
        return a.localeCompare(b);
      });

    const archive = {
      manifest: {
        format: ARCHIVE_FORMAT,
        version: ARCHIVE_VERSION,
        backupId,
        createdAt: new Date().toISOString(),
        database: dbName,
        totalCollections: collectionNames.length,
        totalDocuments: 0,
        collections: []
      },
      collections: {}
    };
    const stats = [];

    for (const name of collectionNames) {
      const collection = db.collection(name);
      const [documents, indexes] = await Promise.all([
        collection.find({}).toArray(),
        collection.indexes().catch(error => {
          if (error.codeName === 'NamespaceNotFound') return [];
          throw error;
        })
      ]);
      const savedIndexes = indexes.filter(index => index.name !== '_id_').map(stripIndexMetadata);
      archive.collections[name] = {
        documents: documents.map(document => BSON.serialize(document).toString('base64')),
        indexes: savedIndexes
      };
      archive.manifest.collections.push({ name, count: documents.length });
      archive.manifest.totalDocuments += documents.length;
      stats.push({ name, documentCount: documents.length });
    }

    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(archive), 'utf8'), { level: 6 });
    const digest = checksum(compressed);
    await fs.promises.writeFile(temporaryPath, compressed, { flag: 'wx', mode: 0o600 });
    try { await fs.promises.chmod(temporaryPath, 0o600); } catch (_) { /* Windows does not support POSIX modes. */ }
    await fs.promises.link(temporaryPath, filePath);
    await fs.promises.unlink(temporaryPath);
    const fileSizeBytes = (await fs.promises.stat(filePath)).size;
    const retentionDays = Math.max(1, parseInt(process.env.BACKUP_RETENTION_DAYS, 10) || 7);

    backupLog.status = 'completed';
    backupLog.fileSizeBytes = fileSizeBytes;
    backupLog.checksumSha256 = digest;
    backupLog.collections = stats;
    backupLog.totalDocuments = archive.manifest.totalDocuments;
    backupLog.completedAt = new Date();
    backupLog.retentionExpiresAt = new Date(Date.now() + retentionDays * 86400000);
    await backupLog.save();
    applyRetentionPolicy().catch(error => console.error('[BackupService] Retention cleanup failed:', error.message));
    return backupLog;
  } catch (error) {
    await fs.promises.rm(temporaryPath, { force: true }).catch(() => {});
    await fs.promises.rm(filePath, { force: true }).catch(() => {});
    backupLog.status = 'failed';
    backupLog.error = error.message;
    await backupLog.save().catch(saveError => console.error('[BackupService] Could not store failed backup status:', saveError.message));
    console.error('[BackupService] Backup failed:', error);
    throw new Error('Backup creation failed. Check backend logs and backup storage availability.');
  }
}

async function verifyBackup(backupId) {
  try {
    const { log, archive, actualChecksum, buffer } = await getArchive(backupId);
    return {
      valid: true,
      backupId: log.backupId,
      filename: log.filename,
      databaseName: log.databaseName,
      checksumSha256: actualChecksum,
      totalCollections: archive.manifest.totalCollections,
      totalDocuments: archive.manifest.totalDocuments,
      collections: archive.manifest.collections,
      fileSizeBytes: buffer.length,
      createdAt: log.createdAt
    };
  } catch (error) {
    return { valid: false, error: error.message };
  }
}

async function restoreArchiveIntoDatabase(targetDb, archive, { dropExisting = true } = {}) {
  const expectedNames = new Set(archive.manifest.collections.map(entry => entry.name));
  let totalRestored = 0;
  const restoredCollections = [];
  const existing = await targetDb.listCollections({}, { nameOnly: true }).toArray();

  if (dropExisting) {
    for (const collection of existing) {
      if (!collection.name.startsWith('system.') && collection.name !== BACKUP_LOG_COLLECTION && !expectedNames.has(collection.name)) {
        await targetDb.collection(collection.name).drop();
      }
    }
  }

  for (const entry of archive.manifest.collections) {
    const name = entry.name;
    const collectionData = archive.collections[name];
    if (dropExisting && existing.some(collection => collection.name === name)) {
      await targetDb.collection(name).drop();
    }
    await targetDb.createCollection(name);
    const indexes = collectionData.indexes.length
      ? collectionData.indexes
      : Object.values(mongoose.models)
        .find(model => model.collection.collectionName === name)
        ?.schema.indexes().map(([key, options]) => ({ key, ...options })) || [];
    for (const index of indexes) await targetDb.collection(name).createIndex(index.key, index);
    const docs = collectionData.documents.map(encoded => BSON.deserialize(Buffer.from(encoded, 'base64')));
    if (docs.length) await targetDb.collection(name).insertMany(docs, { ordered: true });
    restoredCollections.push({ name, restoredCount: docs.length });
    totalRestored += docs.length;
  }

  return { totalRestored, collectionsRestored: restoredCollections };
}

async function restoreBackupToDatabase({ backupId, targetDbName }) {
  const currentDbName = mongoose.connection.db?.databaseName;
  if (typeof targetDbName !== 'string' || !DB_NAME_PATTERN.test(targetDbName) || !targetDbName.startsWith('hostelpro_verify_')) {
    throw new Error('Verification restores must use a database name beginning with hostelpro_verify_.');
  }
  if (!currentDbName || targetDbName === currentDbName) throw new Error('Refusing to restore into the active database in verification mode.');
  const { log, archive } = await getArchive(backupId);
  const client = mongoose.connection.getClient();
  const targetDb = client.db(targetDbName);
  const restored = await restoreArchiveIntoDatabase(targetDb, archive, { dropExisting: true });
  return {
    success: true,
    backupId,
    sourceDatabase: log.databaseName,
    targetDatabase: targetDbName,
    ...restored,
    restoredAt: new Date().toISOString()
  };
}

async function restoreBackup({ backupId, confirmOverwrite } = {}) {
  if (confirmOverwrite !== true) throw new Error('Confirmation is required because this operation replaces current database records.');
  const currentDb = mongoose.connection.db;
  if (!currentDb) throw new Error('Database is not connected.');
  const { log, archive } = await getArchive(backupId);
  const safetyBackup = await createBackup({ triggerType: 'pre_restore' });
  try {
    const restored = await restoreArchiveIntoDatabase(currentDb, archive, { dropExisting: true });
    return {
      success: true,
      backupId,
      sourceDatabase: log.databaseName,
      targetDatabase: currentDb.databaseName,
      safetyBackupId: safetyBackup.backupId,
      ...restored,
      restoredAt: new Date().toISOString()
    };
  } catch (restoreError) {
    try {
      const safetyArchive = await getArchive(safetyBackup.backupId);
      await restoreArchiveIntoDatabase(currentDb, safetyArchive.archive, { dropExisting: true });
      throw new Error(`Restore failed; the pre-restore safety backup ${safetyBackup.backupId} was restored. Original error: ${restoreError.message}`);
    } catch (rollbackError) {
      if (rollbackError.message.includes('safety backup') || rollbackError.message.includes('Original error:')) throw rollbackError;
      throw new Error(`Restore failed and automatic rollback failed. Preserve safety backup ${safetyBackup.backupId} for recovery. ${rollbackError.message}`);
    }
  }
}

async function applyRetentionPolicy() {
  ensureBackupDir();
  const retentionDays = Math.max(1, parseInt(process.env.BACKUP_RETENTION_DAYS, 10) || 7);
  const cutoff = new Date(Date.now() - retentionDays * 86400000);
  const completed = await BackupLog.find({ status: 'completed' }).sort({ createdAt: -1 });
  let cleanedCount = 0;
  for (const log of completed.slice(1)) {
    if (log.createdAt >= cutoff) continue;
    await fs.promises.rm(getBackupPath(log), { force: true });
    await BackupLog.findByIdAndDelete(log._id);
    cleanedCount++;
  }
  return { cleanedCount, cutoffDate: cutoff.toISOString() };
}

async function listBackups() {
  const logs = await BackupLog.find().populate('triggeredBy', 'name email role').sort({ createdAt: -1 });
  return logs.map(log => ({
    id: log._id,
    backupId: log.backupId,
    filename: log.filename,
    fileSizeBytes: log.fileSizeBytes,
    fileSizeFormatted: log.fileSizeBytes ? `${(log.fileSizeBytes / 1024).toFixed(1)} KB` : '0 KB',
    checksumSha256: log.checksumSha256,
    databaseName: log.databaseName,
    collections: log.collections,
    totalDocuments: log.totalDocuments,
    status: log.status,
    error: log.status === 'failed' ? 'Backup operation failed. Check backend logs.' : null,
    triggerType: log.triggerType,
    triggeredBy: log.triggeredBy ? { name: log.triggeredBy.name, email: log.triggeredBy.email } : null,
    createdAt: log.createdAt,
    completedAt: log.completedAt,
    retentionExpiresAt: log.retentionExpiresAt
  }));
}

async function deleteBackup(backupId) {
  validateBackupId(backupId);
  const log = await BackupLog.findOne({ backupId });
  if (!log) throw new Error('Backup record not found.');
  const completedCount = await BackupLog.countDocuments({ status: 'completed' });
  if (log.status === 'completed' && completedCount <= 1) throw new Error('Cannot delete the only remaining valid backup.');
  await fs.promises.rm(getBackupPath(log), { force: true });
  await BackupLog.findByIdAndDelete(log._id);
  return { success: true, backupId };
}

async function getDownloadInfo(backupId) {
  validateBackupId(backupId);
  const log = await BackupLog.findOne({ backupId, status: 'completed' });
  if (!log) return null;
  const filePath = getBackupPath(log);
  const stat = await fs.promises.stat(filePath).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  return stat?.isFile() ? { log, filePath } : null;
}

let scheduledBackupTimer = null;
function startScheduledBackups() {
  if (process.env.BACKUP_SCHEDULE_ENABLED !== 'true' || scheduledBackupTimer) return scheduledBackupTimer;
  const hours = Math.max(1, parseInt(process.env.BACKUP_INTERVAL_HOURS, 10) || 24);
  scheduledBackupTimer = setInterval(() => createBackup({ triggerType: 'scheduled' }).catch(error => console.error('[BackupService] Scheduled backup failed:', error.message)), hours * 3600000);
  scheduledBackupTimer.unref?.();
  console.log(`[BackupService] Scheduled backups enabled (every ${hours}h).`);
  return scheduledBackupTimer;
}

module.exports = {
  createBackup,
  verifyBackup,
  restoreBackup,
  restoreBackupToDatabase,
  restoreArchiveIntoDatabase,
  applyRetentionPolicy,
  listBackups,
  deleteBackup,
  getDownloadInfo,
  startScheduledBackups,
  getBackupDir: () => BACKUP_DIR,
  MANAGED_COLLECTIONS
};
