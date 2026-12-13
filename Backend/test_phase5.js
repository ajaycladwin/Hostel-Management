/**
 * Phase 5 — Data Backup & Recovery Automated Verification Suite
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const mongoose = require('mongoose');

// Configure test environment variables
process.env.PORT = '5095';
process.env.JWT_SECRET = 'testjwtsecret12345678901234567890!';
process.env.ADMIN_EMAIL = 'admin_phase5@test.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_PORT = 5095;
const MONGO_PORT = 27095;
const SOURCE_DB_NAME = `hostel_phase5_source_${Date.now()}`;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/${SOURCE_DB_NAME}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_p5_mongo_${Date.now()}`);
const backupTestDir = path.join(os.tmpdir(), `hostel_p5_backups_${Date.now()}`);
process.env.BACKUP_DIR = backupTestDir;

const results = [];

function recordTest(name, passed, details = '') {
  results.push({ name, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${status}: ${name}${details ? ` -> ${details}` : ''}`);
}

async function request(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const fetchOptions = {
    method: options.method || 'GET',
    headers,
  };
  if (options.body) {
    fetchOptions.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }

  const res = await fetch(url, fetchOptions);
  let data;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/gzip')) {
    data = Buffer.from(await res.arrayBuffer());
  } else if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
  } else {
    data = await res.text();
  }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

async function startMongo() {
  fs.mkdirSync(tempDbDir, { recursive: true });
  const mongodPath = 'C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe';
  
  return new Promise((resolve, reject) => {
    mongodProc = spawn(mongodPath, ['--dbpath', tempDbDir, '--port', String(MONGO_PORT)], { stdio: 'pipe' });
    let started = false;

    mongodProc.stdout.on('data', (data) => {
      if (data.toString().includes('Waiting for connections')) {
        if (!started) {
          started = true;
          resolve();
        }
      }
    });

    mongodProc.stderr.on('data', (data) => {
      console.error('Mongo stderr:', data.toString());
    });

    mongodProc.on('error', (err) => {
      reject(err);
    });

    mongodProc.on('close', (code) => {
      if (!started) reject(new Error(`mongod exited with code ${code}`));
    });
  });
}

async function runAllPhase5Tests() {
  console.log('====================================================');
  console.log('Starting Phase 5 Automated Verification Test Suite');
  console.log('====================================================\n');

  try {
    console.log('[1/4] Starting test MongoDB on port', MONGO_PORT, '...');
    await startMongo();
    console.log('[2/4] Connecting Mongoose to test DB...');
    await mongoose.connect(MONGO_URI);

    const User = require('./models/User');
    const Resident = require('./models/Resident');
    const Room = require('./models/Room');
    const Bill = require('./models/Bill');
    const Payment = require('./models/Payment');
    const PaymentPlan = require('./models/PaymentPlan');
    const Maintenance = require('./models/Maintenance');
    const Expense = require('./models/Expense');
    const Notification = require('./models/Notification');
    const RoomHistory = require('./models/RoomHistory');
    const BackupLog = require('./models/BackupLog');
    const backupService = require('./services/backupService');

    // Seed admin user
    const bcrypt = require('bcryptjs');
    const adminPassHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const adminUser = await User.create({
      name: 'System Admin',
      email: process.env.ADMIN_EMAIL,
      password: adminPassHash,
      role: 'admin'
    });

    // Seed staff user
    const staffPassHash = await bcrypt.hash('password123', 10);
    const staffUser = await User.create({
      name: 'Staff Member',
      email: 'staff_p5@test.com',
      password: staffPassHash,
      role: 'staff'
    });

    // Seed resident user
    const resPassHash = await bcrypt.hash('password123', 10);
    const resUser = await User.create({
      name: 'Resident John',
      email: 'john_p5@test.com',
      password: resPassHash,
      role: 'resident',
      phone: '+15005550088'
    });

    // Seed Room
    const room = await Room.create({
      roomNumber: 'A-201',
      block: 'A',
      floor: 2,
      capacity: 2,
      occupied: 1,
      status: 'Available'
    });

    // Seed Resident profile
    const resident = await Resident.create({
      userId: resUser._id,
      registerNumber: 'REG-P5-001',
      phone: '+15005550088',
      department: 'Mechanical Engineering',
      year: 3,
      room: room._id,
      emergencyContact: '+15005550099',
      checkInDate: new Date(),
      status: 'Active'
    });

    // Seed Bill
    const bill = await Bill.create({
      resident: resident._id,
      room: room._id,
      roomFee: 500,
      utilityFee: 50,
      totalAmount: 550,
      dueDate: new Date('2026-08-15'),
      paymentStatus: 'Paid',
      paidAt: new Date()
    });

    // Seed Payment
    const payment = await Payment.create({
      bill: bill._id,
      resident: resident._id,
      amount: 550,
      paymentMethod: 'UPI',
      transactionReference: 'pay_p5_test_999',
      status: 'Success',
      paidAt: new Date()
    });

    // Seed PaymentPlan
    const plan = await PaymentPlan.create({
      resident: resident._id,
      bill: bill._id,
      planName: '3-Month Plan',
      totalAmount: 550,
      numberOfInstallments: 2,
      installmentAmount: 275,
      remainingBalance: 0,
      amountPaid: 550,
      status: 'Completed',
      createdBy: adminUser._id,
      installments: [
        { installmentNumber: 1, amount: 275, dueDate: new Date(), amountPaid: 275, status: 'Paid' },
        { installmentNumber: 2, amount: 275, dueDate: new Date(), amountPaid: 275, status: 'Paid' }
      ]
    });

    // Seed Maintenance
    const maintenance = await Maintenance.create({
      resident: resident._id,
      room: room._id,
      title: 'Water Tap Dripping',
      description: 'Slow drip in bathroom sink',
      category: 'Plumbing',
      status: 'Completed'
    });

    // Seed Expense
    const expense = await Expense.create({
      title: 'Emergency Generator Diesel',
      amount: 180.50,
      category: 'Electricity',
      date: new Date(),
      paymentMethod: 'Cash',
      createdBy: adminUser._id
    });

    // Seed Notification
    const notif = await Notification.create({
      user: resUser._id,
      title: 'Backup Test Notification',
      message: 'Test notification stored in database',
      type: 'info'
    });

    // Seed RoomHistory
    const history = await RoomHistory.create({
      resident: resident._id,
      previousRoom: null,
      previousRoomNumber: null,
      newRoom: room._id,
      newRoomNumber: 'A-201',
      action: 'Allocated',
      reason: 'Initial assignment',
      performedBy: adminUser._id
    });

    // Start Express server
    console.log('[3/4] Starting Express server on port', TEST_PORT, '...');
    const express = require('express');
    const cors = require('cors');
    const authRoutes = require('./routes/authRoutes');
    const userRoutes = require('./routes/userRoutes');
    const residentRoutes = require('./routes/residentRoutes');
    const roomRoutes = require('./routes/roomRoutes');
    const billRoutes = require('./routes/billRoutes');
    const paymentPlanRoutes = require('./routes/paymentPlanRoutes');
    const expenseRoutes = require('./routes/expenseRoutes');
    const reportRoutes = require('./routes/reportRoutes');
    const maintenanceRoutes = require('./routes/maintenanceRoutes');
    const notificationRoutes = require('./routes/notificationRoutes');
    const backupRoutes = require('./routes/backupRoutes');
    const { protect, authorizeRoles } = require('./middleware/authMiddleware');

    const app = express();
    app.use(cors());
    app.use(express.json());

    app.use('/api/auth', authRoutes);
    app.use('/api/users', protect, authorizeRoles('admin', 'staff'), userRoutes);
    app.use('/api/residents', protect, residentRoutes);
    app.use('/api/rooms', protect, authorizeRoles('admin', 'staff'), roomRoutes);
    app.use('/api/bills', protect, authorizeRoles('admin', 'staff', 'resident'), billRoutes);
    app.use('/api/payment-plans', protect, paymentPlanRoutes);
    app.use('/api/expenses', protect, expenseRoutes);
    app.use('/api/reports', protect, reportRoutes);
    app.use('/api/maintenance', protect, authorizeRoles('admin', 'staff', 'resident'), maintenanceRoutes);
    app.use('/api/notifications', protect, notificationRoutes);
    app.use('/api/backups', protect, backupRoutes);

    await new Promise((resolve) => {
      serverInstance = app.listen(TEST_PORT, resolve);
    });

    console.log('[4/4] Executing test cases...\n');

    // Authenticate Admin
    const adminLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }
    });
    const adminToken = adminLoginRes.data.token;
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    // Authenticate Staff
    const staffLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: 'staff_p5@test.com', password: 'password123' }
    });
    const staffToken = staffLoginRes.data.token;
    const staffHeaders = { Authorization: `Bearer ${staffToken}` };

    // Authenticate Resident
    const resLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: 'john_p5@test.com', password: 'password123' }
    });
    const resToken = resLoginRes.data.token;
    const resHeaders = { Authorization: `Bearer ${resToken}` };

    // -------------------------------------------------------------------------
    // TEST 1: A backup is successfully created
    // -------------------------------------------------------------------------
    const createBackupRes = await request('/backups', {
      method: 'POST',
      headers: adminHeaders
    });

    const backupData = createBackupRes.data?.backup;
    const createdBackupId = backupData?.backupId;
    const t1Passed = createBackupRes.status === 201 && 
      Boolean(createdBackupId) && 
      backupData?.status === 'completed' && 
      Boolean(backupData?.checksumSha256) &&
      backupData?.fileSizeBytes > 0;
    recordTest('1. A backup is successfully created', t1Passed, `Status: ${createBackupRes.status}, Backup ID: ${createdBackupId}, Size: ${backupData?.fileSizeBytes} bytes, Checksum: ${backupData?.checksumSha256?.slice(0, 12)}...`);

    // -------------------------------------------------------------------------
    // TEST 2: The backup contains the expected collections
    // -------------------------------------------------------------------------
    const verifyRes = await request(`/backups/${createdBackupId}/verify`, {
      method: 'GET',
      headers: adminHeaders
    });

    const verification = verifyRes.data?.verification;
    const listRes = await request('/backups', { headers: adminHeaders });
    const listedBackup = (listRes.data || []).find(item => item.backupId === createdBackupId);
    const collectionsInBackup = (verification?.collections || []).map(c => c.name);

    const requiredCollections = [
      'users', 'residents', 'rooms', 'maintenances', 'bills', 
      'payments', 'paymentplans', 'notifications', 'expenses', 'roomhistories'
    ];
    const hasAllCollections = requiredCollections.every(c => collectionsInBackup.includes(c));

    const t2Passed = verifyRes.status === 200 && listRes.status === 200 && listedBackup && !Object.prototype.hasOwnProperty.call(listedBackup, 'filePath') &&
      verification?.valid === true && 
      hasAllCollections &&
      verification?.totalDocuments >= 10;
    recordTest('2. The backup contains the expected collections', t2Passed, `Verification Valid: ${verification?.valid}, Collections Found: ${collectionsInBackup.length}/${requiredCollections.length}, Total Documents: ${verification?.totalDocuments}`);

    // -------------------------------------------------------------------------
    // TEST 3: The backup can be restored into a separate test database
    // -------------------------------------------------------------------------
    const targetTestDb = `hostelpro_verify_phase5_${Date.now()}`;
    const restoreRes = await request(`/backups/${createdBackupId}/restore-test`, {
      method: 'POST',
      headers: adminHeaders,
      body: { targetDbName: targetTestDb }
    });

    const restoreResult = restoreRes.data?.result;
    const t3Passed = restoreRes.status === 200 && 
      restoreResult?.success === true && 
      restoreResult?.targetDatabase === targetTestDb && 
      restoreResult?.totalRestored >= 10;
    recordTest('3. The backup can be restored into a separate test database', t3Passed, `Status: ${restoreRes.status}, Source: "${restoreResult?.sourceDatabase}", Target: "${restoreResult?.targetDatabase}", Restored Docs: ${restoreResult?.totalRestored}`);

    // -------------------------------------------------------------------------
    // TEST 4: Important records are present after restoration
    // -------------------------------------------------------------------------
    // Direct inspection of the restored test database
    const client = mongoose.connection.getClient();
    const restoredDb = client.db(targetTestDb);

    const restoredUsers = await restoredDb.collection('users').find({}).toArray();
    const restoredBills = await restoredDb.collection('bills').find({}).toArray();
    const restoredExpenses = await restoredDb.collection('expenses').find({}).toArray();
    const restoredPayments = await restoredDb.collection('payments').find({}).toArray();

    const restoredAdmin = restoredUsers.find(u => u.email === process.env.ADMIN_EMAIL);
    const restoredBill = restoredBills.find(b => b.totalAmount === 550);
    const restoredExpense = restoredExpenses.find(e => e.title === 'Emergency Generator Diesel');
    const restoredPayment = restoredPayments.find(p => p.transactionReference === 'pay_p5_test_999');

    const t4Passed = Boolean(restoredAdmin) && Boolean(restoredBill) && Boolean(restoredExpense) && Boolean(restoredPayment) && restoredBill.paymentStatus === 'Paid' && restoredBill._id.toString() === bill._id.toString() && restoredBill.resident?._bsontype === 'ObjectId' && restoredBill.dueDate instanceof Date;
    const restoredUserIndexes = await restoredDb.collection('users').indexes();
    const emailUniqueIndex = restoredUserIndexes.some(index => index.name === 'email_1' && index.unique);
    recordTest('4. Restored records retain BSON IDs, dates, relationships, and indexes', t4Passed && emailUniqueIndex, `Admin: ${restoredAdmin?.email}, Bill: ${restoredBill?._id}, Date: ${restoredBill?.dueDate instanceof Date}, Email index: ${emailUniqueIndex}`);

    // Clean up temporary restored test database
    try { await restoredDb.dropDatabase(); } catch(e){}

    // -------------------------------------------------------------------------
    // TEST 5: Only authenticated administrators may use backup endpoints.
    const staffCreate = await request('/backups', { method: 'POST', headers: staffHeaders });
    const staffList = await request('/backups', { method: 'GET', headers: staffHeaders });
    const resCreate = await request('/backups', { method: 'POST', headers: resHeaders });
    const resList = await request('/backups', { method: 'GET', headers: resHeaders });
    const resDownload = await request(`/backups/${createdBackupId}/download`, { method: 'GET', headers: resHeaders });
    const staffRestore = await request(`/backups/${createdBackupId}/restore`, { method: 'POST', headers: staffHeaders, body: { confirmOverwrite: true } });
    const resRestore = await request(`/backups/${createdBackupId}/restore`, { method: 'POST', headers: resHeaders, body: { confirmOverwrite: true } });
    const staffDelete = await request(`/backups/${createdBackupId}`, { method: 'DELETE', headers: staffHeaders });
    const resDelete = await request(`/backups/${createdBackupId}`, { method: 'DELETE', headers: resHeaders });
    const staffVerify = await request(`/backups/${createdBackupId}/verify`, { headers: staffHeaders });
    const resVerify = await request(`/backups/${createdBackupId}/verify`, { headers: resHeaders });
    const t5Passed = [staffCreate, staffList, resCreate, resList, resDownload, staffRestore, resRestore, staffDelete, resDelete, staffVerify, resVerify].every(result => result.status === 403);
    recordTest('5. Staff and residents cannot access, verify, restore, or delete backups', t5Passed, `Denied responses: ${[staffCreate, staffList, resCreate, resList, resDownload, staffRestore, resRestore, staffDelete, resDelete, staffVerify, resVerify].map(result => result.status).join('/')}`);

    // TEST 6: Actual restore replaces active test-database contents after making a safety backup.
    const originalAdmin = await User.findById(adminUser._id).lean();
    await User.updateOne({ _id: adminUser._id }, { $set: { name: 'Changed before restore' } });
    const currentRestoreRes = await request(`/backups/${createdBackupId}/restore`, {
      method: 'POST', headers: adminHeaders, body: { confirmOverwrite: true }
    });
    const currentRestore = currentRestoreRes.data?.result;
    const restoredAdminLive = await User.findById(adminUser._id).lean();
    const safetyLog = currentRestore?.safetyBackupId && await BackupLog.findOne({ backupId: currentRestore.safetyBackupId });
    const safetyFileExists = safetyLog ? fs.existsSync(safetyLog.filePath) : false;
    const t6Passed = currentRestoreRes.status === 200 && currentRestore?.success === true && restoredAdminLive?.name === originalAdmin?.name && safetyLog?.status === 'completed' && safetyLog?.triggerType === 'pre_restore' && safetyFileExists;
    recordTest('6. Active restore overwrites records only after creating a valid safety backup', t6Passed, `Restore status: ${currentRestoreRes.status}; restored name: ${restoredAdminLive?.name}; safety archive: ${safetyFileExists}`);

    const missingConfirmation = await request(`/backups/${createdBackupId}/restore`, { method: 'POST', headers: adminHeaders, body: {} });
    recordTest('7. Restore without explicit overwrite confirmation is rejected', missingConfirmation.status === 400, `Status: ${missingConfirmation.status}`);

    const corruptLog = await backupService.createBackup({ triggerType: 'manual' });
    const corruptPath = corruptLog.filePath;
    const corruptBytes = fs.readFileSync(corruptPath);
    corruptBytes[corruptBytes.length - 1] ^= 0xff;
    fs.writeFileSync(corruptPath, corruptBytes);
    const corruptVerify = await request(`/backups/${corruptLog.backupId}/verify`, { headers: adminHeaders });
    const corruptRestore = await request(`/backups/${corruptLog.backupId}/restore`, { method: 'POST', headers: adminHeaders, body: { confirmOverwrite: true } });
    recordTest('8. Corrupted archive is rejected for verification and restore', corruptVerify.status === 400 && corruptRestore.status === 400, `Verify: ${corruptVerify.status}, Restore: ${corruptRestore.status}`);

    const downloadRes = await request(`/backups/${createdBackupId}/download`, { headers: adminHeaders });
    const downloadMatches = downloadRes.status === 200 && Buffer.isBuffer(downloadRes.data) && downloadRes.data.length === backupData.fileSizeBytes && downloadRes.headers.get('content-disposition')?.includes(backupData.filename);
    recordTest('9. Administrator can download the original compressed archive', downloadMatches, `Status: ${downloadRes.status}; bytes: ${downloadRes.data?.length}`);

    const deleteCandidate = await backupService.createBackup({ triggerType: 'manual' });
    const deleteCandidatePath = deleteCandidate.filePath;
    const deleteRes = await request(`/backups/${deleteCandidate.backupId}`, { method: 'DELETE', headers: adminHeaders });
    const deletedLog = await BackupLog.findOne({ backupId: deleteCandidate.backupId });
    recordTest('10. Deleting a backup removes its file and history entry', deleteRes.status === 200 && !fs.existsSync(deleteCandidatePath) && !deletedLog, `Status: ${deleteRes.status}; file remains: ${fs.existsSync(deleteCandidatePath)}`);

    const nonExistentRes = await request('/backups/non_existent_backup_999/verify', { headers: adminHeaders });
    recordTest('11. Invalid backup IDs are rejected', nonExistentRes.status === 400, `Status: ${nonExistentRes.status}`);

    const legacyBackupId = `backup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const legacyUserId = new mongoose.Types.ObjectId();
    const legacyResidentId = new mongoose.Types.ObjectId();
    const legacyBillId = new mongoose.Types.ObjectId();
    const legacyCreatedAt = new Date('2026-01-02T03:04:05.000Z');
    const legacyArchive = {
      manifest: {
        version: '1.0.0', backupId: legacyBackupId, createdAt: legacyCreatedAt.toISOString(), database: SOURCE_DB_NAME,
        totalCollections: 3, totalDocuments: 3,
        collections: [{ name: 'users', count: 1 }, { name: 'residents', count: 1 }, { name: 'bills', count: 1 }]
      },
      collections: {
        users: [{ _id: legacyUserId.toString(), name: 'Legacy Admin', createdAt: legacyCreatedAt.toISOString() }],
        residents: [{ _id: legacyResidentId.toString(), userId: legacyUserId.toString() }],
        bills: [{ _id: legacyBillId.toString(), resident: legacyResidentId.toString(), room: new mongoose.Types.ObjectId().toString(), totalAmount: 42, dueDate: legacyCreatedAt.toISOString() }]
      }
    };
    const legacyFilename = `${legacyBackupId}.json.gz`;
    const legacyPath = path.join(backupTestDir, legacyFilename);
    const legacyCompressed = zlib.gzipSync(Buffer.from(JSON.stringify(legacyArchive)));
    fs.writeFileSync(legacyPath, legacyCompressed);
    await BackupLog.create({
      backupId: legacyBackupId, filename: legacyFilename, filePath: legacyPath, fileSizeBytes: legacyCompressed.length,
      checksumSha256: crypto.createHash('sha256').update(legacyCompressed).digest('hex'), databaseName: SOURCE_DB_NAME,
      totalDocuments: 3, status: 'completed', collections: [{ name: 'users', documentCount: 1 }, { name: 'residents', documentCount: 1 }, { name: 'bills', documentCount: 1 }]
    });
    const legacyVerification = await backupService.verifyBackup(legacyBackupId);
    const legacyTarget = `hostelpro_verify_legacy_${Date.now()}`;
    const legacyRestore = await backupService.restoreBackupToDatabase({ backupId: legacyBackupId, targetDbName: legacyTarget });
    const legacyDb = mongoose.connection.getClient().db(legacyTarget);
    const restoredLegacyBill = await legacyDb.collection('bills').findOne({ _id: legacyBillId });
    const legacyPassed = legacyVerification.valid && legacyRestore.success && restoredLegacyBill?.resident?._bsontype === 'ObjectId' && restoredLegacyBill.dueDate instanceof Date;
    recordTest('12. Previous JSON archives remain verifiable and restore common ObjectId/date fields', legacyPassed, `Valid: ${legacyVerification.valid}; restored BSON references/date: ${Boolean(restoredLegacyBill?.resident?._bsontype === 'ObjectId' && restoredLegacyBill?.dueDate instanceof Date)}`);
    await legacyDb.dropDatabase();

    // -------------------------------------------------------------------------
    // TEST 7: Retention cleanup does not delete valid recent backups
    // -------------------------------------------------------------------------
    // Create a 2nd backup
    const secondBackupLog = await backupService.createBackup({ triggerType: 'manual' });

    // Simulate an older expired backup record (10 days old)
    const oldBackupId = `backup_old_${Date.now()}`;
    const oldFilename = `old_backup_test_${Date.now()}.json.gz`;
    const oldFilePath = path.join(backupService.getBackupDir(), oldFilename);
    fs.writeFileSync(oldFilePath, 'mock expired backup content');

    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const oldLog = new BackupLog({
      backupId: oldBackupId,
      filename: oldFilename,
      filePath: oldFilePath,
      databaseName: SOURCE_DB_NAME,
      status: 'completed',
      fileSizeBytes: 200,
      createdAt: tenDaysAgo,
      totalDocuments: 5
    });
    await oldLog.save();

    // Run retention cleanup
    const retentionResult = await backupService.applyRetentionPolicy();

    // Verify expired file was deleted, but newest backup was kept
    const oldFileStillExists = fs.existsSync(oldFilePath);
    const newestStillExists = await BackupLog.findOne({ backupId: secondBackupLog.backupId });

    // Safety guard: Test deleting the ONLY remaining backup is prevented
    let lastBackupDeletionBlocked = false;
    try {
      await BackupLog.deleteMany({ backupId: { $ne: secondBackupLog.backupId } });
      await backupService.deleteBackup(secondBackupLog.backupId);
    } catch (delErr) {
      lastBackupDeletionBlocked = delErr.message.includes('Cannot delete the only remaining valid backup');
    }

    const t7Passed = !oldFileStillExists && 
      Boolean(newestStillExists) && 
      lastBackupDeletionBlocked;
    recordTest('13. Retention cleanup does not delete valid recent backups', t7Passed, `Expired File Removed: ${!oldFileStillExists}, Newest Backup Kept: ${Boolean(newestStillExists)}, Sole Backup Deletion Blocked: ${lastBackupDeletionBlocked}`);

    // -------------------------------------------------------------------------
    // TEST 8: Existing hostel management features continue working
    // -------------------------------------------------------------------------
    const billsRes = await request('/bills', { method: 'GET', headers: adminHeaders });
    const roomsRes = await request('/rooms', { method: 'GET', headers: adminHeaders });
    const expensesRes = await request('/expenses', { method: 'GET', headers: adminHeaders });
    const notifsRes = await request('/notifications', { method: 'GET', headers: adminHeaders });

    const t8Passed = billsRes.status === 200 && 
      roomsRes.status === 200 && 
      expensesRes.status === 200 && 
      notifsRes.status === 200;
    recordTest('14. Existing hostel management features continue working normally', t8Passed, `Bills: ${billsRes.status}, Rooms: ${roomsRes.status}, Expenses: ${expensesRes.status}, Notifications: ${notifsRes.status}`);

    console.log('\n====================================================');
    const passedCount = results.filter(r => r.passed).length;
    console.log(`Phase 5 Test Summary: ${passedCount}/${results.length} PASSED`);
    console.log('====================================================\n');

    if (passedCount === results.length) {
      console.log('ALL PHASE 5 TESTS PASSED SUCCESSFULLY!');
    } else {
      console.error('SOME PHASE 5 TESTS FAILED!');
      process.exitCode = 1;
    }

  } catch (err) {
    console.error('Error running Phase 5 tests:', err);
    process.exitCode = 1;
  } finally {
    console.log('Cleaning up test resources...');
    if (serverInstance) {
      try { serverInstance.close(); } catch(e){}
    }
    if (mongoose.connection.readyState !== 0) {
      try { await mongoose.disconnect(); } catch(e){}
    }
    if (mongodProc) {
      try { mongodProc.kill(); } catch(e){}
    }
    try {
      fs.rmSync(tempDbDir, { recursive: true, force: true });
      fs.rmSync(backupTestDir, { recursive: true, force: true });
    } catch(e){}
  }
}

runAllPhase5Tests();

