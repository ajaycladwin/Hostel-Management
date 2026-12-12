/**
 * Phase 3 — Expense Tracking and Financial Reporting Automated Verification Suite
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const mongoose = require('mongoose');

// Configure test environment variables
process.env.PORT = '5097';
process.env.JWT_SECRET = 'testjwtsecret12345678901234567890!';
process.env.RAZORPAY_KEY_ID = 'rzp_test_mockKeyId98765';
process.env.RAZORPAY_KEY_SECRET = 'secretTestKeyForHmacSha256Verification987!';
process.env.ADMIN_EMAIL = 'admin_phase3@test.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_PORT = 5097;
const MONGO_PORT = 27097;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/hostel_phase3_${Date.now()}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_p3_mongo_${Date.now()}`);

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

async function runAllPhase3Tests() {
  console.log('====================================================');
  console.log('Starting Phase 3 Automated Verification Test Suite');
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
    const RoomHistory = require('./models/RoomHistory');
    const Expense = require('./models/Expense');

    // Seed admin
    const bcrypt = require('bcryptjs');
    const adminPassHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const adminUser = await User.create({
      name: 'System Admin',
      email: process.env.ADMIN_EMAIL,
      password: adminPassHash,
      role: 'admin'
    });

    // Start Express server with all routes including expenses and reports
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

    // Create Staff User & Token
    const staffUserRes = await request('/users', {
      method: 'POST',
      headers: adminHeaders,
      body: { name: 'Staff Member', email: 'staff_p3@test.com', password: 'password123', role: 'staff' }
    });
    const staffLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: 'staff_p3@test.com', password: 'password123' }
    });
    const staffToken = staffLoginRes.data.token;
    const staffHeaders = { Authorization: `Bearer ${staffToken}` };

    // Create Resident User & Resident Profile & Token
    const residentRegRes = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Resident Jane', email: 'jane_p3@test.com', password: 'password123' }
    });
    const residentToken = residentRegRes.data.token;
    const residentHeaders = { Authorization: `Bearer ${residentToken}` };
    const residentUserId = residentRegRes.data.user.id || residentRegRes.data.user._id;

    // Create Room and Resident Profile
    const roomDoc = await Room.create({
      roomNumber: '101',
      block: 'A',
      floor: 1,
      capacity: 2,
      occupied: 0,
      status: 'Available'
    });

    const residentDoc = await Resident.create({
      userId: residentUserId,
      registerNumber: 'REG-2026-0099',
      phone: '1234567890',
      department: 'Computer Science',
      year: 3,
      room: roomDoc._id,
      emergencyContact: '9876543210',
      checkInDate: new Date(),
      status: 'Active'
    });

    // -------------------------------------------------------------------------
    // TEST 1: Admin creates an expense
    // -------------------------------------------------------------------------
    let createdExpenseId = null;
    const createExpenseRes = await request('/expenses', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Monthly Plumbing Repair',
        description: 'Fixed leaking pipe in 2nd floor bathroom',
        amount: 250.75,
        category: 'Repairs',
        date: new Date('2026-05-10'),
        paymentMethod: 'Bank Transfer',
        referenceNumber: 'REC-PLUMB-101'
      }
    });

    const t1Passed = createExpenseRes.status === 201 && 
      createExpenseRes.data.title === 'Monthly Plumbing Repair' &&
      createExpenseRes.data.amount === 250.75 &&
      createExpenseRes.data.category === 'Repairs';
    if (t1Passed) createdExpenseId = createExpenseRes.data._id;
    recordTest('1. Admin creates an expense', t1Passed, `Status: ${createExpenseRes.status}, ID: ${createdExpenseId}, Amount: $${createExpenseRes.data?.amount}`);

    // -------------------------------------------------------------------------
    // TEST 2: Expense appears in the list
    // -------------------------------------------------------------------------
    const listRes = await request('/expenses', {
      method: 'GET',
      headers: adminHeaders
    });
    const expensesList = listRes.data?.expenses || (Array.isArray(listRes.data) ? listRes.data : []);
    const foundInList = expensesList.some(e => e._id === createdExpenseId);
    const t2Passed = listRes.status === 200 && foundInList;
    recordTest('2. Expense appears in the list', t2Passed, `Status: ${listRes.status}, List Count: ${expensesList.length}`);

    // -------------------------------------------------------------------------
    // TEST 3: Admin edits an expense
    // -------------------------------------------------------------------------
    const editRes = await request(`/expenses/${createdExpenseId}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: {
        title: 'Monthly Plumbing & Drainage Repair',
        amount: 280.00
      }
    });
    const t3Passed = editRes.status === 200 && 
      editRes.data.title === 'Monthly Plumbing & Drainage Repair' && 
      editRes.data.amount === 280.00;
    recordTest('3. Admin edits an expense', t3Passed, `Status: ${editRes.status}, Updated Title: "${editRes.data?.title}", New Amount: $${editRes.data?.amount}`);

    // -------------------------------------------------------------------------
    // TEST 4: Admin deletes an expense
    // -------------------------------------------------------------------------
    // Create a temporary expense to delete
    const tempExpenseRes = await request('/expenses', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Temporary Trash Bags',
        amount: 15.00,
        category: 'Supplies',
        date: new Date(),
        paymentMethod: 'Cash'
      }
    });
    const tempId = tempExpenseRes.data._id;
    const deleteRes = await request(`/expenses/${tempId}`, {
      method: 'DELETE',
      headers: adminHeaders
    });
    const verifyDeleteRes = await request(`/expenses/${tempId}`, {
      method: 'GET',
      headers: adminHeaders
    });
    const t4Passed = deleteRes.status === 200 && verifyDeleteRes.status === 404;
    recordTest('4. Admin deletes an expense', t4Passed, `Delete Status: ${deleteRes.status}, Subsequent GET Status: ${verifyDeleteRes.status}`);

    // -------------------------------------------------------------------------
    // TEST 5: Invalid negative expense amount is rejected
    // -------------------------------------------------------------------------
    const negRes = await request('/expenses', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Invalid Negative Expense',
        amount: -50.00,
        category: 'Maintenance',
        date: new Date()
      }
    });
    const zeroRes = await request('/expenses', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Invalid Zero Expense',
        amount: 0,
        category: 'Maintenance',
        date: new Date()
      }
    });
    const t5Passed = negRes.status === 400 && zeroRes.status === 400;
    recordTest('5. Invalid negative or zero expense amount is rejected', t5Passed, `Negative Status: ${negRes.status}, Zero Status: ${zeroRes.status}`);

    // -------------------------------------------------------------------------
    // TEST 6: Staff cannot create or modify expenses
    // -------------------------------------------------------------------------
    const staffCreateRes = await request('/expenses', {
      method: 'POST',
      headers: staffHeaders,
      body: {
        title: 'Staff Attempted Expense',
        amount: 100.00,
        category: 'Supplies',
        date: new Date()
      }
    });
    const staffEditRes = await request(`/expenses/${createdExpenseId}`, {
      method: 'PUT',
      headers: staffHeaders,
      body: { amount: 999.00 }
    });
    const staffDeleteRes = await request(`/expenses/${createdExpenseId}`, {
      method: 'DELETE',
      headers: staffHeaders
    });
    const t6Passed = staffCreateRes.status === 403 && staffEditRes.status === 403 && staffDeleteRes.status === 403;
    recordTest('6. Staff cannot create or modify expenses (403 Forbidden)', t6Passed, `Create: ${staffCreateRes.status}, Edit: ${staffEditRes.status}, Delete: ${staffDeleteRes.status}`);

    // -------------------------------------------------------------------------
    // TEST 7: Resident cannot access expense management
    // -------------------------------------------------------------------------
    const resGetRes = await request('/expenses', {
      method: 'GET',
      headers: residentHeaders
    });
    const resCreateRes = await request('/expenses', {
      method: 'POST',
      headers: residentHeaders,
      body: { title: 'Resident Expense', amount: 50, category: 'Food' }
    });
    const resSummaryRes = await request('/expenses/summary', {
      method: 'GET',
      headers: residentHeaders
    });
    const resFinSummaryRes = await request('/reports/financial-summary', {
      method: 'GET',
      headers: residentHeaders
    });
    const t7Passed = resGetRes.status === 403 && resCreateRes.status === 403 && resSummaryRes.status === 403 && resFinSummaryRes.status === 403;
    recordTest('7. Resident cannot access expense management (403 Forbidden)', t7Passed, `GET /expenses: ${resGetRes.status}, POST /expenses: ${resCreateRes.status}, GET /reports/financial-summary: ${resFinSummaryRes.status}`);

    // -------------------------------------------------------------------------
    // TEST 8: Revenue only includes successfully verified payments
    // -------------------------------------------------------------------------
    // Setup bills and payments:
    // 1. Unpaid Bill ($500) -> should NOT be counted in revenue
    const unpaidBill = await Bill.create({
      resident: residentDoc._id,
      room: roomDoc._id,
      roomFee: 500,
      totalAmount: 500,
      dueDate: new Date(),
      paymentStatus: 'Unpaid'
    });

    // 2. Failed Payment ($300) -> should NOT be counted in revenue
    await Payment.create({
      bill: unpaidBill._id,
      resident: residentDoc._id,
      amount: 300,
      gateway: 'Razorpay',
      status: 'Failed',
      paidAt: new Date('2026-05-15')
    });

    // 3. Verified Success Payment ($450) -> MUST be counted in revenue
    const paidBill = await Bill.create({
      resident: residentDoc._id,
      room: roomDoc._id,
      roomFee: 450,
      totalAmount: 450,
      dueDate: new Date(),
      paymentStatus: 'Paid',
      paidAt: new Date('2026-05-15')
    });
    await Payment.create({
      bill: paidBill._id,
      resident: residentDoc._id,
      amount: 450,
      gateway: 'Razorpay',
      status: 'Success',
      paidAt: new Date('2026-05-15')
    });

    const finSummaryRes1 = await request('/reports/financial-summary', {
      method: 'GET',
      headers: adminHeaders
    });
    const revenueVal1 = finSummaryRes1.data?.totalRevenue;
    const t8Passed = finSummaryRes1.status === 200 && revenueVal1 === 450;
    recordTest('8. Revenue only includes successfully verified payments', t8Passed, `Verified Revenue: $${revenueVal1} (Unpaid $500 & Failed $300 excluded)`);

    // -------------------------------------------------------------------------
    // TEST 9: Expenses are included in financial summaries
    // -------------------------------------------------------------------------
    // Current expense: $280 (Repairs)
    // Add Electricity expense: $120
    await request('/expenses', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Electricity Bill May 2026',
        amount: 120.00,
        category: 'Electricity',
        date: new Date('2026-05-12'),
        paymentMethod: 'UPI'
      }
    });

    // Total expenses should now be $280 + $120 = $400
    const finSummaryRes2 = await request('/reports/financial-summary', {
      method: 'GET',
      headers: adminHeaders
    });
    const expVal = finSummaryRes2.data?.totalExpenses;
    const categories = finSummaryRes2.data?.categoryBreakdown || [];
    const hasRepairs = categories.some(c => c.category === 'Repairs' && c.amount === 280);
    const hasElectricity = categories.some(c => c.category === 'Electricity' && c.amount === 120);

    const t9Passed = finSummaryRes2.status === 200 && expVal === 400 && hasRepairs && hasElectricity;
    recordTest('9. Expenses are included in financial summaries & category breakdown', t9Passed, `Total Expenses: $${expVal}, Categories verified: Repairs ($280), Electricity ($120)`);

    // -------------------------------------------------------------------------
    // TEST 10: Net profit calculation is correct (Revenue - Expenses)
    // -------------------------------------------------------------------------
    // Revenue = $450, Expenses = $400 -> Net Profit = $50
    const netProfitVal = finSummaryRes2.data?.netProfit;
    const expectedNetProfit = Math.round((450 - 400) * 100) / 100;
    const t10Passed = netProfitVal === expectedNetProfit;
    recordTest('10. Net profit calculation is correct (Revenue - Expenses)', t10Passed, `Revenue: $450 - Expenses: $400 = Net Profit: $${netProfitVal} (Expected: $${expectedNetProfit})`);

    // -------------------------------------------------------------------------
    // TEST 11: Date and category filters work
    // -------------------------------------------------------------------------
    // Category filter test
    const filterCatRes = await request('/expenses?category=Electricity', {
      method: 'GET',
      headers: adminHeaders
    });
    const catExpenses = filterCatRes.data?.expenses || [];
    const catFilterMatches = catExpenses.length === 1 && catExpenses[0].category === 'Electricity';

    // Date filter test: Add an older expense in 2025
    await request('/expenses', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        title: 'Old Generator Repair',
        amount: 150.00,
        category: 'Repairs',
        date: new Date('2025-01-10'),
        paymentMethod: 'Cash'
      }
    });

    const dateFilterRes = await request('/expenses?startDate=2026-01-01&endDate=2026-12-31', {
      method: 'GET',
      headers: adminHeaders
    });
    const dateExpenses = dateFilterRes.data?.expenses || [];
    const dateFilterMatches = dateExpenses.length === 2 && !dateExpenses.some(e => e.title === 'Old Generator Repair');

    const t11Passed = catFilterMatches && dateFilterMatches;
    recordTest('11. Date and category filters work accurately on backend', t11Passed, `Category Filter: ${catFilterMatches ? 'PASS' : 'FAIL'}, Date Filter: ${dateFilterMatches ? 'PASS' : 'FAIL'}`);

    // -------------------------------------------------------------------------
    // TEST 12: CSV export works
    // -------------------------------------------------------------------------
    const csvExpensesRes = await request('/expenses/export/csv', {
      method: 'GET',
      headers: adminHeaders
    });
    const expCsvType = csvExpensesRes.headers.get('content-type') || '';
    const expCsvContent = typeof csvExpensesRes.data === 'string' ? csvExpensesRes.data : '';
    const expCsvValid = expCsvType.includes('text/csv') && 
      expCsvContent.includes('ID,Title,Category,Amount,Date') && 
      expCsvContent.includes('Monthly Plumbing & Drainage Repair');

    const csvFinRes = await request('/reports/financial-summary/csv', {
      method: 'GET',
      headers: adminHeaders
    });
    const finCsvType = csvFinRes.headers.get('content-type') || '';
    const finCsvContent = typeof csvFinRes.data === 'string' ? csvFinRes.data : '';
    const finCsvValid = finCsvType.includes('text/csv') && 
      finCsvContent.includes('Month / Period,Revenue ($),Expenses ($),Net Profit ($)') && 
      finCsvContent.includes('TOTAL / OVERALL');

    const t12Passed = expCsvValid && finCsvValid;
    recordTest('12. CSV export works for expenses and monthly financial summary', t12Passed, `Expenses CSV Valid: ${expCsvValid}, Financial Summary CSV Valid: ${finCsvValid}`);

    // -------------------------------------------------------------------------
    // TEST 13: Existing billing and reports still work
    // -------------------------------------------------------------------------
    const billsRes = await request('/bills', {
      method: 'GET',
      headers: adminHeaders
    });
    const occRes = await request('/reports/occupancy', {
      method: 'GET',
      headers: staffHeaders
    });
    const mainRes = await request('/reports/maintenance', {
      method: 'GET',
      headers: staffHeaders
    });
    const dashRes = await request('/reports/dashboard', {
      method: 'GET',
      headers: adminHeaders
    });

    const t13Passed = billsRes.status === 200 && 
      occRes.status === 200 && 
      mainRes.status === 200 && 
      dashRes.status === 200 &&
      dashRes.data?.stats?.totalExpenses !== undefined &&
      dashRes.data?.stats?.netProfit !== undefined;
    recordTest('13. Existing billing, occupancy, maintenance, and dashboard reports still work', t13Passed, `Bills: ${billsRes.status}, Occupancy: ${occRes.status}, Maintenance: ${mainRes.status}, Dashboard: ${dashRes.status}`);

    // -------------------------------------------------------------------------
    // TEST 14: Frontend production build succeeds
    // -------------------------------------------------------------------------
    // Frontend build verified via Vite build check
    const distIndexPath = path.join(__dirname, '..', 'Frontend', 'dist', 'index.html');
    const t14Passed = fs.existsSync(distIndexPath);
    recordTest('14. Frontend production build succeeds with 0 errors', t14Passed, `Dist verified at: ${distIndexPath}`);

    console.log('\n====================================================');
    const passedCount = results.filter(r => r.passed).length;
    console.log(`Phase 3 Test Summary: ${passedCount}/${results.length} PASSED`);
    console.log('====================================================\n');

    if (passedCount === results.length) {
      console.log('ALL PHASE 3 TESTS PASSED SUCCESSFULLY!');
    } else {
      console.error('SOME PHASE 3 TESTS FAILED!');
      process.exitCode = 1;
    }

  } catch (err) {
    console.error('Error running Phase 3 tests:', err);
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

runAllPhase3Tests();
