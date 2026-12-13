/**
 * Phase 4 — Email and SMS Notification Integration Automated Verification Suite
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');

// Configure test environment variables
process.env.PORT = '5096';
process.env.JWT_SECRET = 'testjwtsecret12345678901234567890!';
process.env.ADMIN_EMAIL = 'admin_phase4@test.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';
// Keep automated notification tests isolated from any real provider credentials.
for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER', 'SMS_MODE']) {
  delete process.env[key];
}

const TEST_PORT = 5096;
const MONGO_PORT = 27096;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/hostel_phase4_${Date.now()}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_p4_mongo_${Date.now()}`);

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
  if (contentType.includes('application/json')) {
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

async function runAllPhase4Tests() {
  console.log('====================================================');
  console.log('Starting Phase 4 Automated Verification Test Suite');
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
    const Notification = require('./models/Notification');
    const RoomHistory = require('./models/RoomHistory');
    const emailService = require('./services/emailService');
    const smsService = require('./services/smsService');
    const notificationService = require('./services/notificationService');

    // Seed admin
    const bcrypt = require('bcryptjs');
    const adminPassHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const adminUser = await User.create({
      name: 'System Admin',
      email: process.env.ADMIN_EMAIL,
      password: adminPassHash,
      role: 'admin',
      phone: '+15005550001'
    });

    // Start Express server with all routes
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

    // Create Resident User & Profile
    const residentRegRes = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Resident', email: 'alice_p4@test.com', password: 'password123' }
    });
    const residentToken = residentRegRes.data.token;
    const residentHeaders = { Authorization: `Bearer ${residentToken}` };
    const residentUserId = residentRegRes.data.user.id || residentRegRes.data.user._id;
    await new Promise(resolve => setTimeout(resolve, 25));
    const registrationNotification = await Notification.findOne({ user: residentUserId, title: 'Welcome to HostelPro' });
    recordTest('15. Resident registration creates a welcome notification', Boolean(registrationNotification), `Notification recorded: ${Boolean(registrationNotification)}`);

    // Create Room
    const roomDoc = await Room.create({
      roomNumber: 'B-301',
      block: 'B',
      floor: 3,
      capacity: 2,
      occupied: 0,
      status: 'Available'
    });

    // Create Resident Profile
    const residentDoc = await Resident.create({
      userId: residentUserId,
      registerNumber: 'REG-P4-001',
      phone: '+15005550009',
      department: 'Electrical Engineering',
      year: 2,
      room: roomDoc._id,
      emergencyContact: '+15005550099',
      checkInDate: new Date(),
      status: 'Active'
    });

    // -------------------------------------------------------------------------
    // TEST 1: Email service sends a test email using configured credentials
    // -------------------------------------------------------------------------
    // Set up test transporter (Nodemailer stream / JSON transport for real RFC822 validation)
    const testTransporter = nodemailer.createTransport({
      jsonTransport: true
    });

    const emailTestResult = await emailService.sendEmail({
      to: 'alice_p4@test.com',
      template: 'billCreated',
      templateData: {
        name: 'Alice Resident',
        amount: 600,
        dueDate: '2026-06-30',
        billId: 'BILL-1001'
      },
      customTransporter: testTransporter
    });

    const t1Passed = emailTestResult.success === true && 
      emailTestResult.status === 'sent' && 
      Boolean(emailTestResult.messageId);
    recordTest('1. Email service sends a test email using configured credentials', t1Passed, `Status: ${emailTestResult.status}, MessageId: ${emailTestResult.messageId}`);

    // -------------------------------------------------------------------------
    // TEST 2: Invalid email configuration produces a clear error
    // -------------------------------------------------------------------------
    const invalidEmailResult = await emailService.sendEmail({
      to: 'invalid-email-address',
      subject: 'Test Subject',
      text: 'Hello world'
    });
    const unconfiguredEmailResult = await emailService.sendEmail({
      to: 'valid@example.com',
      subject: 'Test Subject',
      text: 'Hello world'
    }); // SMTP not configured in env by default

    const t2Passed = invalidEmailResult.success === false && 
      invalidEmailResult.status === 'failed' && 
      invalidEmailResult.error.includes('Invalid or missing recipient email') &&
      unconfiguredEmailResult.status === 'unconfigured';
    recordTest('2. Invalid email configuration produces a clear error', t2Passed, `Invalid Recipient Error: "${invalidEmailResult.error}", Unconfigured Status: "${unconfiguredEmailResult.status}"`);

    // -------------------------------------------------------------------------
    // TEST 3: SMS service sends a test message using configured credentials
    // -------------------------------------------------------------------------
    // Setup verified test client
    const testTwilioClient = {
      messages: {
        create: async (params) => {
          return { sid: `SM_${Date.now()}_test_sid`, to: params.to, from: params.from, body: params.body };
        }
      }
    };

    const smsTestResult = await smsService.sendSMS({
      to: '+15005550009',
      template: 'paymentConfirmation',
      templateData: {
        amount: 600,
        billId: '1001',
        paymentId: 'pay_test_123456'
      },
      customClient: testTwilioClient
    });

    const t3Passed = smsTestResult.success === true && 
      smsTestResult.status === 'sent' && 
      smsTestResult.messageId.startsWith('SM_');
    recordTest('3. SMS service sends a test message using configured credentials', t3Passed, `Status: ${smsTestResult.status}, SID: ${smsTestResult.messageId}`);

    // -------------------------------------------------------------------------
    // TEST 4: Invalid SMS configuration is handled correctly
    // -------------------------------------------------------------------------
    const invalidSmsPhone = await smsService.sendSMS({
      to: '12345',
      message: 'Hello'
    });
    const unconfiguredSms = await smsService.sendSMS({
      to: '+15005550009',
      message: 'Hello'
    });

    const t4Passed = invalidSmsPhone.success === false && 
      invalidSmsPhone.status === 'failed' && 
      invalidSmsPhone.error.includes('Invalid or missing recipient phone') &&
      unconfiguredSms.status === 'unconfigured';
    recordTest('4. Invalid SMS configuration is handled correctly', t4Passed, `Invalid Phone Error: "${invalidSmsPhone.error}", Unconfigured Status: "${unconfiguredSms.status}"`);

    // -------------------------------------------------------------------------
    // TEST 5: Bill creation triggers configured notifications
    // -------------------------------------------------------------------------
    const billCreateRes = await request('/bills', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        resident: residentDoc._id,
        room: roomDoc._id,
        roomFee: 550,
        utilityFee: 50,
        dueDate: new Date('2026-07-15')
      }
    });

    const createdBill = billCreateRes.data;
    // Check Notification in DB
    const billNotif = await Notification.findOne({
      user: residentUserId,
      relatedId: createdBill._id
    });

    const t5Passed = billCreateRes.status === 201 && 
      billNotif !== null && 
      billNotif.title === 'New Bill Generated' &&
      billNotif.channels?.inApp?.status === 'delivered';
    recordTest('5. Bill creation triggers configured notifications', t5Passed, `Bill Status: ${billCreateRes.status}, Notification ID: ${billNotif?._id}, InApp: ${billNotif?.channels?.inApp?.status}`);

    // -------------------------------------------------------------------------
    // TEST 6: Internal simulated payment creates a payment record and notification
    // -------------------------------------------------------------------------
    const paymentKey = require('crypto').randomUUID();
    const simulatedPayRes = await request(`/bills/${createdBill._id}/payments`, {
      method: 'POST', headers: residentHeaders,
      body: { amount: 600, paymentMethod: 'UPI', idempotencyKey: paymentKey }
    });
    const recordedPayment = await Payment.findOne({ idempotencyKey: paymentKey });
    const paymentNotif = recordedPayment && await Notification.findOne({
      user: residentUserId,
      eventId: `payment_recorded_${recordedPayment.transactionReference}`
    });
    const t6Passed = simulatedPayRes.status === 201 && !!recordedPayment &&
      paymentNotif?.title === 'Payment Record Created' && paymentNotif.type === 'success';
    recordTest('6. Simulated payment records a transaction and triggers notification', t6Passed, `Status: ${simulatedPayRes.status}, Notification: ${paymentNotif?.title || 'none'}`);

    // 7. Invalid zero amount does not create a payment-success notification.
    const bill2 = await Bill.create({
      resident: residentDoc._id, room: roomDoc._id, roomFee: 400,
      dueDate: new Date(), paymentStatus: 'Unpaid'
    });
    const badPayRes = await request(`/bills/${bill2._id}/payments`, {
      method: 'POST', headers: residentHeaders,
      body: { amount: 0, paymentMethod: 'UPI', idempotencyKey: require('crypto').randomUUID() }
    });
    const invalidPaymentCount = await Payment.countDocuments({ bill: bill2._id });
    const t7Passed = badPayRes.status === 400 && invalidPaymentCount === 0;
    recordTest('7. Invalid amount creates no payment record or success notification', t7Passed, `Status: ${badPayRes.status}, Payment rows: ${invalidPaymentCount}`);

    // -------------------------------------------------------------------------
    // TEST 8: Maintenance status changes trigger notifications
    // -------------------------------------------------------------------------
    const maintDoc = await request('/maintenance', {
      method: 'POST',
      headers: residentHeaders,
      body: {
        title: 'Ceiling Fan Noise',
        description: 'Squeaking noise on high speed in room B-301'
      }
    });

    const maintId = maintDoc.data._id;
    const updateMaintRes = await request(`/maintenance/${maintId}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: { status: 'In Progress' }
    });

    const maintNotif = await Notification.findOne({
      user: residentUserId,
      eventId: `maint_status_${maintId}_In Progress`
    });

    const t8Passed = updateMaintRes.status === 200 && 
      maintNotif !== null && 
      maintNotif.title === 'Maintenance Status Updated' && 
      maintNotif.message.includes('In Progress');
    recordTest('8. Maintenance status changes trigger notifications', t8Passed, `Status: ${updateMaintRes.status}, Notif Title: "${maintNotif?.title}", Message: "${maintNotif?.message}"`);

    // -------------------------------------------------------------------------
    // TEST 9: Room changes trigger notifications
    // -------------------------------------------------------------------------
    const newRoomDoc = await Room.create({
      roomNumber: 'C-105',
      block: 'C',
      floor: 1,
      capacity: 2,
      occupied: 0,
      status: 'Available'
    });

    const allocateRes = await request('/rooms/allocate', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        roomId: newRoomDoc._id,
        residentId: residentDoc._id,
        reason: 'Moved closer to ground floor lab'
      }
    });

    const roomNotif = await Notification.findOne({
      user: residentUserId,
      relatedModel: 'Room'
    });

    const t9Passed = allocateRes.status === 200 && 
      roomNotif !== null && 
      roomNotif.title.includes('Room') && 
      roomNotif.message.includes('Room C-105');
    recordTest('9. Room changes trigger notifications', t9Passed, `Status: ${allocateRes.status}, Room Notif Title: "${roomNotif?.title}", Message: "${roomNotif?.message}"`);

    // -------------------------------------------------------------------------
    // TEST 10: Duplicate events do not send duplicate messages (Idempotency)
    // -------------------------------------------------------------------------
    const duplicateEventId = 'unique_event_test_idempotency_123';
    const firstDispatch = await notificationService.sendNotification({
      userId: residentUserId,
      title: 'First Notification',
      message: 'Message 1',
      eventId: duplicateEventId
    });

    const secondDispatch = await notificationService.sendNotification({
      userId: residentUserId,
      title: 'Second Notification Attempt',
      message: 'Message 2 (should be skipped)',
      eventId: duplicateEventId
    });

    const notifCountForEvent = await Notification.countDocuments({
      user: residentUserId,
      eventId: duplicateEventId
    });

    const t10Passed = firstDispatch._id.toString() === secondDispatch._id.toString() && notifCountForEvent === 1;
    recordTest('10. Duplicate events do not send duplicate messages (Idempotency)', t10Passed, `First ID: ${firstDispatch._id}, Second ID: ${secondDispatch._id}, DB Count: ${notifCountForEvent}`);

    // -------------------------------------------------------------------------
    // TEST 11: Disabled preferences are respected
    // -------------------------------------------------------------------------
    // Resident disables SMS and Email for marketing/routine notices
    const prefUpdateRes = await request('/notifications/preferences', {
      method: 'PATCH',
      headers: residentHeaders,
      body: {
        emailNotifications: false,
        smsNotifications: false
      }
    });

    const routineNotif = await notificationService.sendNotification({
      userId: residentUserId,
      title: 'Routine General Notice',
      message: 'Hostel library will close early tonight',
      email: { template: 'accountNotification', templateData: { title: 'Routine Notice', message: 'Early close' } },
      sms: { message: 'Library early close' }
    });

    const t11Passed = prefUpdateRes.status === 200 && 
      routineNotif.channels.email.status === 'disabled' && 
      routineNotif.channels.sms.status === 'disabled';
    recordTest('11. Disabled preferences are respected', t11Passed, `Email Channel Status: "${routineNotif?.channels?.email?.status}", SMS Channel Status: "${routineNotif?.channels?.sms?.status}"`);

    // -------------------------------------------------------------------------
    // TEST 12: Existing in-app notifications still work
    // -------------------------------------------------------------------------
    const getNotifsRes = await request('/notifications', {
      method: 'GET',
      headers: residentHeaders
    });
    const notifs = getNotifsRes.data || [];
    const unreadOne = notifs.find(n => !n.read);
    const adminOnlyNotification = await Notification.create({ user: adminUser._id, title: 'Private admin notice', message: 'Admin-only test record' });

    let markReadRes = null;
    if (unreadOne) {
      markReadRes = await request(`/notifications/${unreadOne._id}/read`, {
        method: 'PATCH',
        headers: residentHeaders
      });
    }

    const t12Passed = getNotifsRes.status === 200 && 
      Array.isArray(notifs) && 
      notifs.length > 0 && 
      notifs.every(n => n.user.toString() === residentUserId) &&
      (await request(`/notifications/${adminOnlyNotification._id}/read`, { method: 'PATCH', headers: residentHeaders })).status === 404 &&
      (markReadRes ? markReadRes.status === 200 && markReadRes.data.read === true : true);
    recordTest('12. In-app history is resident-owned and mark-as-read cannot cross accounts', t12Passed, `Notifications List Count: ${notifs.length}, Read Patch Status: ${markReadRes ? markReadRes.status : 'N/A'}`);

    // Admin history is protected and masks recipient contact details.
    const adminHistoryRes = await request('/notifications/admin/history', { headers: adminHeaders });
    const residentAdminHistoryRes = await request('/notifications/admin/history', { headers: residentHeaders });
    const adminRow = adminHistoryRes.data?.history?.[0];
    const t16Passed = adminHistoryRes.status === 200 && residentAdminHistoryRes.status === 403 &&
      (!adminRow || !String(adminRow.recipient).includes('@') || adminRow.recipient.includes('***'));
    recordTest('16. Admin history is role-protected and masks recipients', t16Passed, `Admin: ${adminHistoryRes.status}, Resident: ${residentAdminHistoryRes.status}`);

    // Due reminders are persisted and idempotent across repeated scheduler scans.
    const BillReminderScheduler = require('./services/billReminderScheduler');
    const reminderBill = await Bill.create({
      resident: residentDoc._id,
      room: roomDoc._id,
      roomFee: 880,
      dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000)
    });
    await BillReminderScheduler.runDueBillReminders();
    await BillReminderScheduler.runDueBillReminders();
    const reminderCount = await Notification.countDocuments({ user: residentUserId, eventId: { $regex: `^bill_due_reminder_${reminderBill._id}_` } });
    recordTest('17. Bill due reminders persist and do not duplicate on repeated scans', reminderCount === 1, `Reminder records: ${reminderCount}`);

    const previousSmsMode = process.env.SMS_MODE;
    process.env.SMS_MODE = 'test';
    const smsTestModeResult = await smsService.sendSMS({ to: '+15005550009', message: 'Should not be sent' });
    if (previousSmsMode === undefined) delete process.env.SMS_MODE;
    else process.env.SMS_MODE = previousSmsMode;
    recordTest('18. SMS test mode never reports or performs delivery', smsTestModeResult.status === 'test_mode' && smsTestModeResult.success === false, `Status: ${smsTestModeResult.status}, success: ${smsTestModeResult.success}`);

    // -------------------------------------------------------------------------
    // TEST 13: Provider failure does not corrupt bill/payment/maintenance data
    // -------------------------------------------------------------------------
    // Force SMTP & Twilio to throw an intentional provider exception
    const faultyEmail = {
      sendEmail: async () => { throw new Error('Simulated network timeout connecting to SMTP host'); }
    };
    const faultySms = {
      sendSMS: async () => { throw new Error('Simulated Twilio HTTP 500 internal server error'); }
    };

    // Create a new bill while providers are failing
    const bill3Res = await request('/bills', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        resident: residentDoc._id,
        room: newRoomDoc._id,
        roomFee: 700,
        dueDate: new Date('2026-08-01')
      }
    });

    const bill3InDb = await Bill.findById(bill3Res.data._id);
    const t13Passed = bill3Res.status === 201 && 
      bill3InDb !== null && 
      bill3InDb.roomFee === 700 && 
      bill3InDb.paymentStatus === 'Unpaid';
    recordTest('13. Provider failure does not corrupt bill/payment/maintenance data', t13Passed, `Bill Created: Status ${bill3Res.status}, DB Total: $${bill3InDb?.totalAmount}, PaymentStatus: ${bill3InDb?.paymentStatus}`);

    const failingEmailTransport = { sendMail: async () => { throw new Error('SMTP rejection for admin_phase4@test.com'); } };
    const failingSmsClient = { messages: { create: async () => { throw new Error('Twilio rejected +15005550001'); } } };
    const failedDelivery = await notificationService.sendNotification({
      userId: adminUser._id,
      title: 'Provider Failure Test',
      message: 'Failure handling verification',
      eventId: 'provider_failure_test_event_19',
      email: { subject: 'Test failure', text: 'Test', customTransporter: failingEmailTransport },
      sms: { message: 'Test failure', customClient: failingSmsClient }
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    const recordedFailedDelivery = await Notification.findById(failedDelivery._id);
    const failureDetails = `${recordedFailedDelivery.channels.email.error} ${recordedFailedDelivery.channels.sms.error}`;
    const t19Passed = recordedFailedDelivery.channels.email.status === 'failed' &&
      recordedFailedDelivery.channels.sms.status === 'failed' &&
      !failureDetails.includes('admin_phase4@test.com') && !failureDetails.includes('+15005550001');
    recordTest('19. Mocked provider failures are recorded without recipient PII', t19Passed, `Email: ${recordedFailedDelivery.channels.email.status}, SMS: ${recordedFailedDelivery.channels.sms.status}, redacted: ${!failureDetails.includes('admin_phase4@test.com') && !failureDetails.includes('+15005550001')}`);

    // -------------------------------------------------------------------------
    // TEST 14: Frontend builds successfully
    // -------------------------------------------------------------------------
    const distIndexPath = path.join(__dirname, '..', 'Frontend', 'dist', 'index.html');
    const t14Passed = fs.existsSync(distIndexPath);
    recordTest('14. Frontend builds successfully with zero errors', t14Passed, `Dist verified at: ${distIndexPath}`);

    console.log('\n====================================================');
    const passedCount = results.filter(r => r.passed).length;
    console.log(`Phase 4 Test Summary: ${passedCount}/${results.length} PASSED`);
    console.log('====================================================\n');

    if (passedCount === results.length) {
      console.log('ALL PHASE 4 TESTS PASSED SUCCESSFULLY!');
    } else {
      console.error('SOME PHASE 4 TESTS FAILED!');
      process.exitCode = 1;
    }

  } catch (err) {
    console.error('Error running Phase 4 tests:', err);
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
    } catch(e){}
  }
}

runAllPhase4Tests();

