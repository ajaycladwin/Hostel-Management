/**
 * Phase 7 & 8 — Complete Audit, Registration & Security Regression Verification Suite
 * Tests real Express server + isolated MongoDB instance (never touches production DB).
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const mongoose = require('mongoose');

process.env.PORT = '5094';
process.env.JWT_SECRET = 'testauditjwtsecret123456789012345678!';
process.env.RAZORPAY_KEY_ID = 'rzp_test_mockKeyId98765';
process.env.RAZORPAY_KEY_SECRET = 'secretTestKeyForHmacSha256Verification987!';
process.env.ADMIN_EMAIL = 'admin_audit@test.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_PORT = 5094;
const MONGO_PORT = 27094;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/hostel_audit_e2e_${Date.now()}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_audit_mongo_${Date.now()}`);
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
  if (options.body !== undefined) {
    fetchOptions.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }
  const res = await fetch(url, fetchOptions);
  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    try { data = await res.json(); } catch (e) { data = null; }
  } else {
    data = await res.text();
  }
  return { status: res.status, ok: res.ok, data };
}

async function startMongo() {
  fs.mkdirSync(tempDbDir, { recursive: true });
  const mongodPath = 'C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe';
  return new Promise((resolve, reject) => {
    mongodProc = spawn(mongodPath, ['--dbpath', tempDbDir, '--port', String(MONGO_PORT)], { stdio: 'pipe' });
    let started = false;
    mongodProc.stdout.on('data', (data) => {
      if (data.toString().includes('Waiting for connections') && !started) {
        started = true;
        resolve();
      }
    });
    mongodProc.stderr.on('data', (d) => console.error('Mongo stderr:', d.toString()));
    mongodProc.on('error', reject);
    mongodProc.on('close', (code) => {
      if (!started) reject(new Error(`mongod exited with code ${code}`));
    });
  });
}

async function runAuditSuite() {
  console.log('====================================================');
  console.log('Starting Complete Project Audit & Registration E2E Suite');
  console.log('====================================================\n');

  try {
    await startMongo();
    await mongoose.connect(MONGO_URI);

    const User = require('./models/User');
    const Resident = require('./models/Resident');
    const Room = require('./models/Room');
    const Bill = require('./models/Bill');
    const Payment = require('./models/Payment');
    const PaymentPlan = require('./models/PaymentPlan');
    const Maintenance = require('./models/Maintenance');
    const bcrypt = require('bcryptjs');

    const adminPassHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const adminUser = await User.create({
      name: 'Audit Admin',
      email: process.env.ADMIN_EMAIL,
      password: adminPassHash,
      role: 'admin'
    });

    const express = require('express');
    const cors = require('cors');
    const { protect, authorizeRoles } = require('./middleware/authMiddleware');
    const app = express();
    app.use(cors());
    app.use(express.json());

    app.use('/api/auth', require('./routes/authRoutes'));
    app.use('/api/users', protect, authorizeRoles('admin', 'staff'), require('./routes/userRoutes'));
    app.use('/api/residents', protect, require('./routes/residentRoutes'));
    app.use('/api/rooms', protect, authorizeRoles('admin', 'staff'), require('./routes/roomRoutes'));
    app.use('/api/maintenance', protect, authorizeRoles('admin', 'staff', 'resident'), require('./routes/maintenanceRoutes'));
    app.use('/api/bills', protect, authorizeRoles('admin', 'staff', 'resident'), require('./routes/billRoutes'));
    app.use('/api/payment-plans', protect, require('./routes/paymentPlanRoutes'));
    app.use('/api/expenses', protect, require('./routes/expenseRoutes'));
    app.use('/api/reports', protect, require('./routes/reportRoutes'));
    app.use('/api/notifications', protect, require('./routes/notificationRoutes'));
    app.use('/api/backups', protect, require('./routes/backupRoutes'));

    await new Promise((resolve) => {
      serverInstance = app.listen(TEST_PORT, resolve);
    });

    const adminLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }
    });
    const adminToken = adminLogin.data.token;
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    // -------------------------------------------------------------------------
    // PHASE 7: REGISTRATION BUG REGRESSION TESTS
    // -------------------------------------------------------------------------
    // 1. Successful resident registration
    const regSuccess = await request('/auth/register', {
      method: 'POST',
      body: { name: '  New Resident  ', email: '  New.Resident@Test.com ', password: 'password123', role: 'resident' }
    });
    recordTest(
      '1. Successful resident registration normalizes fields and returns JWT',
      regSuccess.status === 201 &&
      regSuccess.data?.user?.role === 'resident' &&
      regSuccess.data?.user?.name === 'New Resident' &&
      regSuccess.data?.user?.email === 'new.resident@test.com' &&
      Boolean(regSuccess.data?.token),
      `Status: ${regSuccess.status}, Email: ${regSuccess.data?.user?.email}`
    );

    // 2. Duplicate email rejection (case-insensitive)
    const dupReg = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Duplicate', email: 'new.resident@test.com', password: 'password123' }
    });
    recordTest(
      '2. Duplicate email registration is rejected with 400',
      dupReg.status === 400 && dupReg.data?.message?.includes('already exists'),
      `Status: ${dupReg.status}, Message: "${dupReg.data?.message}"`
    );

    // 3. Invalid inputs rejected cleanly with 400 (no 500 crashes)
    const wsName = await request('/auth/register', {
      method: 'POST',
      body: { name: '   ', email: 'ws@test.com', password: 'password123' }
    });
    const badEmail = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Valid Name', email: 'not-an-email', password: 'password123' }
    });
    const shortPw = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Valid Name', email: 'shortpw@test.com', password: '123' }
    });
    const nosqlPayload = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Hacker', email: { '$ne': '' }, password: 'password123' }
    });
    recordTest(
      '3. Invalid registration inputs (whitespace, bad email, short pw, NoSQL object) return 400',
      wsName.status === 400 && badEmail.status === 400 && shortPw.status === 400 && nosqlPayload.status === 400,
      `WS: ${wsName.status}, BadEmail: ${badEmail.status}, ShortPW: ${shortPw.status}, NoSQL: ${nosqlPayload.status}`
    );

    // 4. Login immediately after registration
    const loginAfterReg = await request('/auth/login', {
      method: 'POST',
      body: { email: 'NEW.RESIDENT@TEST.COM', password: 'password123' }
    });
    const newResToken = loginAfterReg.data?.token;
    const newResHeaders = { Authorization: `Bearer ${newResToken}` };
    recordTest(
      '4. Newly registered resident can log in immediately',
      loginAfterReg.status === 200 && Boolean(newResToken) && loginAfterReg.data?.user?.role === 'resident',
      `Status: ${loginAfterReg.status}`
    );

    // 5. Public attempts to register as Admin/Staff (including mixed case) rejected
    const adminAttempt1 = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bad Admin', email: 'badadmin1@test.com', password: 'password123', role: 'admin' }
    });
    const adminAttempt2 = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bad Admin 2', email: 'badadmin2@test.com', password: 'password123', role: 'Admin' }
    });
    const staffAttempt = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bad Staff', email: 'badstaff@test.com', password: 'password123', role: 'staff' }
    });
    recordTest(
      '5. Public attempts to register as admin/Admin/staff are rejected (400)',
      adminAttempt1.status === 400 && adminAttempt2.status === 400 && staffAttempt.status === 400,
      `admin: ${adminAttempt1.status}, Admin: ${adminAttempt2.status}, staff: ${staffAttempt.status}`
    );

    // 6. Newly registered resident without Resident profile does not hit 404/500 on core routes
    const nrMaint = await request('/maintenance', { headers: newResHeaders });
    const nrBills = await request('/bills', { headers: newResHeaders });
    const nrPlans = await request('/payment-plans', { headers: newResHeaders });
    const nrHist = await request('/residents/my/room-history', { headers: newResHeaders });
    const nrDash = await request('/reports/dashboard', { headers: newResHeaders });
    recordTest(
      '6. Newly registered resident gets clean 200 responses across Dashboard/Maintenance/Billing/History',
      nrMaint.status === 200 && nrBills.status === 200 && nrPlans.status === 200 && nrHist.status === 200 && nrDash.status === 200,
      `Maint: ${nrMaint.status}, Bills: ${nrBills.status}, Plans: ${nrPlans.status}, Hist: ${nrHist.status}, Dash: ${nrDash.status}`
    );

    // -------------------------------------------------------------------------
    // SECURITY & REGRESSION FIX VERIFICATION
    // -------------------------------------------------------------------------
    // 7. Deleted user token rejected cleanly with 401 (no 500 TypeError)
    const tempUserReg = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Temp User', email: 'tempdel@test.com', password: 'password123' }
    });
    await User.findByIdAndDelete(tempUserReg.data.user.id);
    const deletedTokenRes = await request('/auth/profile', {
      headers: { Authorization: `Bearer ${tempUserReg.data.token}` }
    });
    recordTest(
      '7. JWT belonging to a deleted user is rejected with 401 (not 500)',
      deletedTokenRes.status === 401,
      `Status: ${deletedTokenRes.status}`
    );

    // 8. Maintenance route RBAC & ownership protection
    const resUser2Reg = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Other Resident', email: 'otherres@test.com', password: 'password123' }
    });
    const res2Token = resUser2Reg.data.token;
    const res2Headers = { Authorization: `Bearer ${res2Token}` };
    const room = await Room.create({ roomNumber: 'D-101', block: 'D', floor: 1, capacity: 2, occupied: 0 });
    const resident1Doc = await Resident.create({
      userId: regSuccess.data.user.id,
      registerNumber: 'REG-AUD-01',
      phone: '+15550001111',
      department: 'CS',
      year: 1,
      room: room._id
    });
    const resident2Doc = await Resident.create({
      userId: resUser2Reg.data.user.id,
      registerNumber: 'REG-AUD-02',
      phone: '+15550002222',
      department: 'IT',
      year: 2,
      room: room._id
    });

    const maintCreate = await request('/maintenance', {
      method: 'POST',
      headers: newResHeaders,
      body: { title: 'Broken Light', description: 'Desk lamp flickers' }
    });
    const maintId = maintCreate.data._id;

    // Resident cannot PATCH status or DELETE or read another's ticket or tamper status in PUT
    const resPatchStatus = await request(`/maintenance/${maintId}/status`, {
      method: 'PATCH',
      headers: newResHeaders,
      body: { status: 'Completed' }
    });
    const resDeleteMaint = await request(`/maintenance/${maintId}`, {
      method: 'DELETE',
      headers: newResHeaders
    });
    const otherReadMaint = await request(`/maintenance/${maintId}`, {
      headers: res2Headers
    });
    await request(`/maintenance/${maintId}`, {
      method: 'PUT',
      headers: newResHeaders,
      body: { title: 'Broken Light Updated', status: 'Completed' }
    });
    const maintInDb = await Maintenance.findById(maintId);

    recordTest(
      '8. Maintenance routes enforce RBAC (PATCH/DELETE blocked for residents) and ownership',
      resPatchStatus.status === 403 &&
      resDeleteMaint.status === 403 &&
      otherReadMaint.status === 403 &&
      maintInDb.status === 'Pending' &&
      maintInDb.title === 'Broken Light Updated',
      `PATCH: ${resPatchStatus.status}, DELETE: ${resDeleteMaint.status}, OtherGET: ${otherReadMaint.status}, DB Status: ${maintInDb.status}`
    );

    // 9. Dashboard resident recentMaintenance fix
    const dashWithMaint = await request('/reports/dashboard', { headers: newResHeaders });
    recordTest(
      '9. Resident dashboard shows their actual recent maintenance tickets',
      dashWithMaint.status === 200 &&
      Array.isArray(dashWithMaint.data.recentMaintenance) &&
      dashWithMaint.data.recentMaintenance.length === 1 &&
      dashWithMaint.data.recentMaintenance[0].title === 'Broken Light Updated',
      `Count: ${dashWithMaint.data?.recentMaintenance?.length}`
    );

    // 10. CSV Export includes legacy Paid bills consistently with summary total
    const legacyBill = await Bill.create({
      resident: resident1Doc._id,
      room: room._id,
      roomFee: 300,
      totalAmount: 300,
      dueDate: new Date('2026-04-01'),
      paymentStatus: 'Paid',
      paidAt: new Date('2026-04-02')
    });
    const finSummary = await request('/reports/financial-summary', { headers: adminHeaders });
    const finCsv = await request('/reports/financial-summary/csv', { headers: adminHeaders });
    recordTest(
      '10. Financial CSV monthly rows include legacy Paid bills matching totalRevenue',
      finSummary.data.totalRevenue === 300 &&
      typeof finCsv.data === 'string' &&
      finCsv.data.includes('Apr 2026') &&
      finCsv.data.includes('300.00'),
      `Summary Rev: $${finSummary.data?.totalRevenue}, CSV has Apr 2026 300.00: ${finCsv.data?.includes('Apr 2026')}`
    );

    // 11. getPaymentPlanByBill prioritizes Active plan over older Cancelled plan
    const billForPlan = await Bill.create({
      resident: resident1Doc._id,
      room: room._id,
      roomFee: 600,
      totalAmount: 600,
      dueDate: new Date('2026-05-01'),
      paymentStatus: 'Unpaid'
    });
    const oldCancelledPlan = await PaymentPlan.create({
      resident: resident1Doc._id,
      bill: billForPlan._id,
      planName: 'Old Cancelled',
      totalAmount: 600,
      numberOfInstallments: 2,
      installmentAmount: 300,
      remainingBalance: 600,
      status: 'Cancelled',
      createdBy: adminUser._id,
      installments: []
    });
    const newActivePlan = await PaymentPlan.create({
      resident: resident1Doc._id,
      bill: billForPlan._id,
      planName: 'New Active Plan',
      totalAmount: 600,
      numberOfInstallments: 2,
      installmentAmount: 300,
      remainingBalance: 600,
      status: 'Active',
      createdBy: adminUser._id,
      installments: []
    });
    const planByBill = await request(`/payment-plans/bill/${billForPlan._id}`, { headers: adminHeaders });
    recordTest(
      '11. getPaymentPlanByBill returns Active plan rather than stale Cancelled plan',
      planByBill.status === 200 && planByBill.data._id === newActivePlan._id.toString(),
      `Returned: ${planByBill.data?.planName}`
    );

    // 12. Admin updates active payment plan & overdue installments sync automatically
    const pastDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const resPlanUpdateBlocked = await request(`/payment-plans/${newActivePlan._id}`, {
      method: 'PUT',
      headers: newResHeaders,
      body: { planName: 'Tampered' }
    });
    const planWithInst = await PaymentPlan.findByIdAndUpdate(
      newActivePlan._id,
      {
        $set: {
          installments: [
            { installmentNumber: 1, amount: 300, dueDate: new Date(Date.now() - 48 * 3600 * 1000), amountPaid: 0, status: 'Pending' },
            { installmentNumber: 2, amount: 300, dueDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), amountPaid: 0, status: 'Pending' }
          ]
        }
      },
      { new: true }
    );
    const syncedPlanRes = await request(`/payment-plans/${planWithInst._id}`, { headers: adminHeaders });
    const adminUpdatePlanRes = await request(`/payment-plans/${planWithInst._id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: { planName: 'Updated Active Plan', dueDates: [pastDate] }
    });
    recordTest(
      '12. Admin can update active plan (resident 403) and past-due installments sync to Overdue',
      resPlanUpdateBlocked.status === 403 &&
      syncedPlanRes.data?.installments?.[0]?.status === 'Overdue' &&
      adminUpdatePlanRes.status === 200 &&
      adminUpdatePlanRes.data?.planName === 'Updated Active Plan',
      `Res PUT: ${resPlanUpdateBlocked.status}, Inst1: ${syncedPlanRes.data?.installments?.[0]?.status}, Updated Name: ${adminUpdatePlanRes.data?.planName}`
    );

    // 13. Payment history endpoint returns owned payments only for residents
    await Payment.create({
      bill: legacyBill._id,
      resident: resident1Doc._id,
      amount: 300,
      gateway: 'Cash',
      status: 'Success',
      paidAt: new Date()
    });
    const adminHistRes = await request('/bills/payments/history', { headers: adminHeaders });
    const res1PayHist = await request('/bills/payments/history', { headers: newResHeaders });
    const res2PayHist = await request('/bills/payments/history', { headers: res2Headers });
    recordTest(
      '13. GET /api/bills/payments/history scopes transaction history strictly by ownership',
      adminHistRes.status === 200 &&
      res1PayHist.status === 200 &&
      res1PayHist.data.length === 1 &&
      res2PayHist.status === 200 &&
      res2PayHist.data.length === 0,
      `Admin: ${adminHistRes.data?.length}, Res1: ${res1PayHist.data?.length}, Res2: ${res2PayHist.data?.length}`
    );

    // 14. Payment plan for partially paid bill uses remaining unpaid balance only
    const partialBill = await Bill.create({
      resident: resident1Doc._id,
      room: room._id,
      roomFee: 1000,
      totalAmount: 1000,
      dueDate: new Date('2026-06-01'),
      paymentStatus: 'Partially Paid'
    });
    await Payment.create({
      bill: partialBill._id,
      resident: resident1Doc._id,
      amount: 400,
      gateway: 'Cash',
      status: 'Success',
      paidAt: new Date()
    });
    const partialPlanRes = await request('/payment-plans', {
      method: 'POST',
      headers: adminHeaders,
      body: { billId: partialBill._id, numberOfInstallments: 2 }
    });
    recordTest(
      '14. Payment plan on partially paid bill covers only remaining balance ($600)',
      partialPlanRes.status === 201 &&
      partialPlanRes.data?.totalAmount === 600 &&
      partialPlanRes.data?.installments?.reduce((s, i) => s + i.amount, 0) === 600,
      `Plan Total: $${partialPlanRes.data?.totalAmount}`
    );

    console.log('\n====================================================');
    const passedCount = results.filter(r => r.passed).length;
    console.log(`Audit & Registration E2E Summary: ${passedCount}/${results.length} PASSED`);
    console.log('====================================================');
    if (passedCount !== results.length) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('FATAL ERROR:', err);
    process.exitCode = 1;
  } finally {
    try { await mongoose.disconnect(); } catch {}
    try { if (serverInstance) serverInstance.close(); } catch {}
    try { if (mongodProc) mongodProc.kill('SIGKILL'); } catch {}
    setTimeout(() => { try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch {} }, 500);
  }
}

runAuditSuite();
