/**
 * Phase 2 — Payment Plans and Room Change History Automated Verification Suite
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const mongoose = require('mongoose');

// Configure test environment variables
process.env.PORT = '5098';
process.env.JWT_SECRET = 'testjwtsecret12345678901234567890!';
process.env.RAZORPAY_KEY_ID = 'rzp_test_mockKeyId98765';
process.env.RAZORPAY_KEY_SECRET = 'secretTestKeyForHmacSha256Verification987!';
process.env.ADMIN_EMAIL = 'admin_phase2@test.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_PORT = 5098;
const MONGO_PORT = 27098;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/hostel_phase2_${Date.now()}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_p2_mongo_${Date.now()}`);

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
  try {
    data = await res.json();
  } catch (e) {
    data = null;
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

async function runAllPhase2Tests() {
  console.log('====================================================');
  console.log('Starting Phase 2 Automated Verification Test Suite');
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

    // Seed admin
    const bcrypt = require('bcryptjs');
    const adminPassHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const adminUser = await User.create({
      name: 'System Admin',
      email: process.env.ADMIN_EMAIL,
      password: adminPassHash,
      role: 'admin'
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

    await new Promise((resolve) => {
      serverInstance = app.listen(TEST_PORT, resolve);
    });

    console.log('[4/4] Executing test cases...\n');

    // -------------------------------------------------------------
    // SETUP: Create admin, staff, residents, rooms, bills
    // -------------------------------------------------------------
    const adminLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }
    });
    const adminToken = adminLogin.data.token;

    // Create staff
    const staffPassHash = await bcrypt.hash('password123', 10);
    const staffUser = await User.create({
      name: 'Staff Member',
      email: 'staff_p2@test.com',
      password: staffPassHash,
      role: 'staff'
    });
    const staffLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: 'staff_p2@test.com', password: 'password123' }
    });
    const staffToken = staffLogin.data.token;

    // Register Resident 1 & Resident 2
    const regRes1 = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Alice Resident', email: 'alice@test.com', password: 'password123', role: 'resident' }
    });
    const res1Token = regRes1.data.token;
    const res1User = regRes1.data.user;

    const regRes2 = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bob Resident', email: 'bob@test.com', password: 'password123', role: 'resident' }
    });
    const res2Token = regRes2.data.token;
    const res2User = regRes2.data.user;

    // Create rooms
    const room1 = await Room.create({
      roomNumber: 'A-101',
      block: 'A',
      floor: 1,
      capacity: 2,
      occupied: 0,
      residents: [],
      status: 'Available'
    });

    const room2 = await Room.create({
      roomNumber: 'A-102',
      block: 'A',
      floor: 1,
      capacity: 1, // capacity 1 for over-capacity test
      occupied: 0,
      residents: [],
      status: 'Available'
    });

    const room3 = await Room.create({
      roomNumber: 'B-201',
      block: 'B',
      floor: 2,
      capacity: 2,
      occupied: 0,
      residents: [],
      status: 'Available'
    });

    // Create resident profiles
    const residentDoc1 = await Resident.create({
      userId: res1User.id,
      registerNumber: 'REG-P2-001',
      phone: '1112223334',
      department: 'CSE',
      year: 2,
      status: 'Active'
    });

    const residentDoc2 = await Resident.create({
      userId: res2User.id,
      registerNumber: 'REG-P2-002',
      phone: '1112223335',
      department: 'ECE',
      year: 3,
      status: 'Active'
    });

    // Create bills
    const bill1 = await Bill.create({
      resident: residentDoc1._id,
      room: room1._id,
      roomFee: 1000,
      utilityFee: 0,
      dueDate: new Date(Date.now() + 30 * 86400000),
      paymentStatus: 'Unpaid'
    });

    const bill2 = await Bill.create({
      resident: residentDoc2._id,
      room: room2._id,
      roomFee: 1200,
      utilityFee: 0,
      dueDate: new Date(Date.now() + 30 * 86400000),
      paymentStatus: 'Unpaid'
    });

    // -------------------------------------------------------------
    // PART A — PAYMENT PLANS TESTS
    // -------------------------------------------------------------
    console.log('--- PART A: PAYMENT PLANS TESTS ---');

    // 1. Admin creates a payment plan for an eligible bill
    const createPlanRes = await request('/payment-plans', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        billId: bill1._id,
        numberOfInstallments: 3,
        planName: 'Fall Semester 3-Installment Plan'
      }
    });
    const plan1 = createPlanRes.data;
    recordTest(
      '1. Admin creates a payment plan for an eligible bill',
      createPlanRes.status === 201 && plan1?._id && plan1.status === 'Active',
      `Status: ${createPlanRes.status}, Plan ID: ${plan1?._id}, Total: $${plan1?.totalAmount}`
    );

    // 2. Installments have correct amounts and due dates
    const installments = plan1?.installments || [];
    const hasCorrectCount = installments.length === 3;
    const hasDueDates = installments.every(inst => inst.dueDate && !isNaN(new Date(inst.dueDate).getTime()));
    recordTest(
      '2. Installments have correct amounts and due dates',
      hasCorrectCount && hasDueDates && installments[0].amount === 333.33 && installments[1].amount === 333.33 && installments[2].amount === 333.34,
      `Installments: [${installments.map(i => `$${i.amount}`).join(', ')}]`
    );

    // 3. Installment totals equal the plan amount
    const instSum = Math.round(installments.reduce((acc, curr) => acc + curr.amount, 0) * 100) / 100;
    recordTest(
      '3. Installment totals equal the plan amount exactly',
      instSum === plan1.totalAmount && instSum === 1000,
      `Sum: $${instSum}, Plan Total: $${plan1.totalAmount}`
    );

    // 4. Resident can view their own plan
    const res1GetPlanRes = await request(`/payment-plans/${plan1._id}`, {
      headers: { Authorization: `Bearer ${res1Token}` }
    });
    recordTest(
      '4. Resident can view their own plan',
      res1GetPlanRes.status === 200 && res1GetPlanRes.data?._id === plan1._id,
      `Status: ${res1GetPlanRes.status}`
    );

    // 5. Resident cannot view another resident's plan
    const res2AccessPlan1Res = await request(`/payment-plans/${plan1._id}`, {
      headers: { Authorization: `Bearer ${res2Token}` }
    });
    recordTest(
      "5. Resident cannot view another resident's plan (403 Forbidden)",
      res2AccessPlan1Res.status === 403,
      `Status: ${res2AccessPlan1Res.status}`
    );

    // 6. Resident cannot create or edit a plan
    const resCreatePlanRes = await request('/payment-plans', {
      method: 'POST',
      headers: { Authorization: `Bearer ${res1Token}` },
      body: { billId: bill1._id, numberOfInstallments: 2 }
    });
    const resCancelPlanRes = await request(`/payment-plans/${plan1._id}/cancel`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${res1Token}` }
    });
    recordTest(
      '6. Resident cannot create or cancel/edit a plan (403 Forbidden)',
      resCreatePlanRes.status === 403 && resCancelPlanRes.status === 403,
      `Create Status: ${resCreatePlanRes.status}, Cancel Status: ${resCancelPlanRes.status}`
    );

    // 6b. Duplicate active plan for same bill is rejected
    const dupPlanRes = await request('/payment-plans', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { billId: bill1._id, numberOfInstallments: 2 }
    });
    recordTest(
      '6b. Prevent duplicate active payment plan for the same bill',
      dupPlanRes.status === 400 && dupPlanRes.data?.message?.includes('already exists'),
      `Status: ${dupPlanRes.status}, Message: "${dupPlanRes.data?.message}"`
    );

    // 7. Resident can initiate payment for an eligible installment
    // Mock Razorpay instance order by setting orderId directly on installment
    const inst1OrderId = `order_inst1_${Date.now()}`;
    await PaymentPlan.updateOne(
      { _id: plan1._id, 'installments.installmentNumber': 1 },
      { $set: { 'installments.$.razorpayOrderId': inst1OrderId } }
    );

    // Test resident initiating for another resident's installment -> 403
    const res2OtherInstRes = await request(`/payment-plans/${plan1._id}/installments/1/create-order`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${res2Token}` }
    });
    recordTest(
      '7. Resident cannot initiate payment for another resident\'s installment (403)',
      res2OtherInstRes.status === 403,
      `Status: ${res2OtherInstRes.status}`
    );

    // 8. Invalid Razorpay signatures are rejected
    const invalidSigRes = await request(`/payment-plans/${plan1._id}/installments/1/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${res1Token}` },
      body: {
        razorpay_order_id: inst1OrderId,
        razorpay_payment_id: 'pay_inst1_fake',
        razorpay_signature: 'invalid_cryptographic_signature_abc123'
      }
    });
    const planAfterInvalid = await PaymentPlan.findById(plan1._id);
    const inst1AfterInvalid = planAfterInvalid.installments.find(i => i.installmentNumber === 1);
    recordTest(
      '8. Invalid Razorpay signatures are rejected and do not mark installment as paid',
      invalidSigRes.status === 400 && inst1AfterInvalid.status === 'Pending',
      `Status: ${invalidSigRes.status}, Installment Status: "${inst1AfterInvalid.status}"`
    );

    // 9. Successful test-mode payment updates the installment and bill correctly
    const validInst1PayId = `pay_inst1_valid_${Date.now()}`;
    const validInst1Sig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${inst1OrderId}|${validInst1PayId}`)
      .digest('hex');

    const validInst1Verify = await request(`/payment-plans/${plan1._id}/installments/1/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${res1Token}` },
      body: {
        razorpay_order_id: inst1OrderId,
        razorpay_payment_id: validInst1PayId,
        razorpay_signature: validInst1Sig
      }
    });

    const planAfterInst1 = await PaymentPlan.findById(plan1._id);
    const bill1AfterInst1 = await Bill.findById(bill1._id);
    const inst1AfterValid = planAfterInst1.installments.find(i => i.installmentNumber === 1);

    recordTest(
      '9. Successful payment updates installment, plan balances, and parent bill to Partially Paid',
      validInst1Verify.status === 200 &&
      inst1AfterValid.status === 'Paid' &&
      planAfterInst1.amountPaid === 333.33 &&
      planAfterInst1.remainingBalance === 666.67 &&
      bill1AfterInst1.paymentStatus === 'Partially Paid',
      `Inst 1 Status: "${inst1AfterValid.status}", Plan Balance: $${planAfterInst1.remainingBalance}, Bill Status: "${bill1AfterInst1.paymentStatus}"`
    );

    // 10. Duplicate payment attempts do not create duplicate successful payments
    const dupPayInst1Res = await request(`/payment-plans/${plan1._id}/installments/1/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${res1Token}` },
      body: {
        razorpay_order_id: inst1OrderId,
        razorpay_payment_id: `pay_inst1_dup_${Date.now()}`,
        razorpay_signature: 'dummy'
      }
    });
    recordTest(
      '10. Duplicate payment attempt on already paid installment is rejected',
      dupPayInst1Res.status === 400 && dupPayInst1Res.data?.message?.includes('already paid'),
      `Status: ${dupPayInst1Res.status}, Message: "${dupPayInst1Res.data?.message}"`
    );

    // 10b. Duplicate payment ID reuse is rejected
    const inst2OrderId = `order_inst2_${Date.now()}`;
    await PaymentPlan.updateOne(
      { _id: plan1._id, 'installments.installmentNumber': 2 },
      { $set: { 'installments.$.razorpayOrderId': inst2OrderId } }
    );
    const reusedSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${inst2OrderId}|${validInst1PayId}`)
      .digest('hex');

    const dupPayIdRes = await request(`/payment-plans/${plan1._id}/installments/2/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${res1Token}` },
      body: {
        razorpay_order_id: inst2OrderId,
        razorpay_payment_id: validInst1PayId,
        razorpay_signature: reusedSig
      }
    });
    recordTest(
      '10b. Reusing already-recorded payment ID is rejected as duplicate payment',
      dupPayIdRes.status === 400 && dupPayIdRes.data?.message?.includes('already been processed'),
      `Status: ${dupPayIdRes.status}, Message: "${dupPayIdRes.data?.message}"`
    );

    // -------------------------------------------------------------
    // PART B — ROOM CHANGE HISTORY TESTS
    // -------------------------------------------------------------
    console.log('\n--- PART B: ROOM CHANGE HISTORY TESTS ---');

    // 1. Allocate a resident to their initial room
    const initAllocRes = await request('/rooms/allocate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        roomId: room1._id,
        residentId: residentDoc1._id,
        reason: 'Fall semester check-in'
      }
    });
    recordTest(
      '1. Allocate a resident to their initial room',
      initAllocRes.status === 200,
      `Status: ${initAllocRes.status}, Message: "${initAllocRes.data?.message}"`
    );

    // 2. Confirm the initial allocation is recorded in RoomHistory
    const res1Hist1 = await RoomHistory.find({ resident: residentDoc1._id });
    recordTest(
      '2. Confirm initial allocation is recorded with no previous room',
      res1Hist1.length === 1 &&
      res1Hist1[0].action === 'Allocated' &&
      res1Hist1[0].previousRoom === null &&
      res1Hist1[0].newRoomNumber === 'A-101' &&
      res1Hist1[0].performedBy.toString() === adminUser._id.toString(),
      `Action: "${res1Hist1[0]?.action}", Prev Room: ${res1Hist1[0]?.previousRoom}, New Room: "${res1Hist1[0]?.newRoomNumber}"`
    );

    // 3. Move the resident to another available room (transfer from room1 A-101 to room3 B-201)
    const transferRes = await request('/rooms/allocate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: {
        roomId: room3._id,
        residentId: residentDoc1._id,
        reason: 'Requested quiet study block'
      }
    });
    recordTest(
      '3. Move resident to another available room',
      transferRes.status === 200 && transferRes.data?.message?.includes('transferred'),
      `Status: ${transferRes.status}, Message: "${transferRes.data?.message}"`
    );

    // 4. Confirm old and new room occupancy counts are correct
    const room1AfterTransfer = await Room.findById(room1._id);
    const room3AfterTransfer = await Room.findById(room3._id);
    recordTest(
      '4. Confirm old and new room occupancy counts are correct',
      room1AfterTransfer.occupied === 0 && room3AfterTransfer.occupied === 1,
      `Old Room (A-101) Occupied: ${room1AfterTransfer.occupied}, New Room (B-201) Occupied: ${room3AfterTransfer.occupied}`
    );

    // 5. Confirm previous and new room details appear in history
    const res1Hist2 = await RoomHistory.find({ resident: residentDoc1._id }).sort({ changeDate: -1 });
    const latestTransfer = res1Hist2[0];
    recordTest(
      '5. Confirm previous and new room details appear in history',
      latestTransfer.action === 'Transferred' &&
      latestTransfer.previousRoomNumber === 'A-101' &&
      latestTransfer.newRoomNumber === 'B-201',
      `Prev: "${latestTransfer.previousRoomNumber}", New: "${latestTransfer.newRoomNumber}"`
    );

    // 6. Confirm date, reason and acting user are recorded
    recordTest(
      '6. Confirm date, reason, and acting staff user are recorded',
      latestTransfer.changeDate &&
      latestTransfer.reason === 'Requested quiet study block' &&
      latestTransfer.performedBy.toString() === staffUser._id.toString(),
      `Reason: "${latestTransfer.reason}", PerformedBy: "${staffUser.name}"`
    );

    // 7. Confirm residents cannot view another resident's history
    const res2AccessRes1Hist = await request(`/residents/${residentDoc1._id}/room-history`, {
      headers: { Authorization: `Bearer ${res2Token}` }
    });
    recordTest(
      "7. Confirm resident cannot view another resident's room history (403 Forbidden)",
      res2AccessRes1Hist.status === 403,
      `Status: ${res2AccessRes1Hist.status}`
    );

    // 7b. Resident can view their own room history
    const res1OwnHist = await request(`/residents/${residentDoc1._id}/room-history`, {
      headers: { Authorization: `Bearer ${res1Token}` }
    });
    recordTest(
      '7b. Resident can view their own room history',
      res1OwnHist.status === 200 && Array.isArray(res1OwnHist.data) && res1OwnHist.data.length === 2,
      `Status: ${res1OwnHist.status}, History Count: ${res1OwnHist.data?.length}`
    );

    // 8. Confirm check-out does not erase room history
    const checkoutRes = await request('/rooms/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        roomId: room3._id,
        residentId: residentDoc1._id,
        reason: 'Graduated / End of semester checkout'
      }
    });

    const res1HistAfterCheckout = await RoomHistory.find({ resident: residentDoc1._id }).sort({ changeDate: -1 });
    const checkoutEntry = res1HistAfterCheckout[0];
    const room3AfterCheckout = await Room.findById(room3._id);

    recordTest(
      '8. Confirm check-out records Checked-Out event and preserves entire room history',
      checkoutRes.status === 200 &&
      res1HistAfterCheckout.length === 3 &&
      checkoutEntry.action === 'Checked-Out' &&
      checkoutEntry.previousRoomNumber === 'B-201' &&
      checkoutEntry.newRoomNumber === null &&
      room3AfterCheckout.occupied === 0,
      `History Entries Preserved: ${res1HistAfterCheckout.length}, Latest: "${checkoutEntry.action}", Room Occupied: ${room3AfterCheckout.occupied}`
    );

    // 9. Confirm over-capacity room changes are rejected
    // Room 2 has capacity 1. Let's allocate Resident 2 to Room 2.
    await request('/rooms/allocate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { roomId: room2._id, residentId: residentDoc2._id }
    });
    // Now Room 2 is Full (occupied = 1, capacity = 1).
    // Re-activate Resident 1 and try to move them into Room 2
    const overCapacityRes = await request('/rooms/allocate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        roomId: room2._id,
        residentId: residentDoc1._id,
        reason: 'Try to overfill room'
      }
    });
    recordTest(
      '9. Confirm over-capacity room changes/allocations are rejected (400)',
      overCapacityRes.status === 400 && overCapacityRes.data?.message?.includes('capacity exceeded'),
      `Status: ${overCapacityRes.status}, Message: "${overCapacityRes.data?.message}"`
    );

    // -------------------------------------------------------------
    // Additional Verification: Existing functionalities
    // -------------------------------------------------------------
    console.log('\n--- ADDITIONAL VERIFICATIONS ---');

    // Existing login and role permissions
    const adminRelogin = await request('/auth/login', {
      method: 'POST',
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }
    });
    recordTest(
      'Existing admin login works',
      adminRelogin.status === 200 && adminRelogin.data?.user?.role === 'admin'
    );

    // Existing billing functionality
    const billsListRes = await request('/bills', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    recordTest(
      'Existing billing functionality works (GET /bills)',
      billsListRes.status === 200 && Array.isArray(billsListRes.data) && billsListRes.data.length >= 2,
      `Bills count: ${billsListRes.data?.length}`
    );

    // Existing room list
    const roomsListRes = await request('/rooms', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    recordTest(
      'Existing room listing works (GET /rooms)',
      roomsListRes.status === 200 && Array.isArray(roomsListRes.data) && roomsListRes.data.length === 3,
      `Rooms count: ${roomsListRes.data?.length}`
    );

    console.log('\n====================================================');
    const totalPassed = results.filter(r => r.passed).length;
    console.log(`Phase 2 Test Summary: ${totalPassed}/${results.length} PASSED`);
    console.log('====================================================');

    if (totalPassed === results.length) {
      console.log('ALL PHASE 2 BACKEND TESTS PASSED SUCCESSFULLY!');
    } else {
      console.error('SOME TESTS FAILED!');
      process.exitCode = 1;
    }

  } catch (err) {
    console.error('FATAL TEST ERROR:', err);
    process.exitCode = 1;
  } finally {
    console.log('Cleaning up test resources...');
    try { await mongoose.disconnect(); } catch(e) {}
    try { if (serverInstance) serverInstance.close(); } catch(e) {}
    try { if (mongodProc) mongodProc.kill('SIGKILL'); } catch(e) {}
    try {
      setTimeout(() => {
        try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch(e) {}
      }, 1000);
    } catch(e) {}
  }
}

runAllPhase2Tests();

