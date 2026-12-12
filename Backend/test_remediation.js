/**
 * Phase 1 — Critical Security Remediation Automated Verification Suite
 * 
 * Tests:
 * 1. Public registration with admin role is rejected (400 Bad Request).
 * 2. Public registration creates resident account.
 * 3. Existing admin and resident login work.
 * 4. Authorized admin can create staff and admin accounts; staff/residents cannot.
 * 5. Users cannot modify their role via profile updates.
 * 6. Admin and staff can create and manage bills.
 * 7. Residents can only view their own bills; cannot access another resident's bills.
 * 8. Residents cannot create, update, or delete bills.
 * 9. Residents cannot manually mark bills as paid.
 * 10. Residents cannot initiate payment for another resident's bill.
 * 11. Mock signatures ('mock_sig') cannot mark bills as paid and are rejected.
 * 12. Invalid cryptographic signatures are rejected and never mark bills as paid.
 * 13. Mismatched order IDs are rejected.
 * 14. Valid Razorpay test payments are cryptographically verified before updating bills.
 * 15. Duplicate payment processing is prevented.
 * 16. Staff/admin can record authorized offline payments.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const mongoose = require('mongoose');

// Configure test environment variables
process.env.PORT = '5099';
process.env.JWT_SECRET = 'testjwtsecret12345678901234567890!';
process.env.RAZORPAY_KEY_ID = 'rzp_test_mockKeyId98765';
process.env.RAZORPAY_KEY_SECRET = 'secretTestKeyForHmacSha256Verification987!';
process.env.ADMIN_EMAIL = 'ajay@gmail.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_PORT = 5099;
const MONGO_PORT = 27099;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/hostel_test_${Date.now()}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_test_mongo_${Date.now()}`);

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

async function runAllTests() {
  console.log('====================================================');
  console.log('Starting Phase 1 Security Remediation Test Suite');
  console.log('====================================================\n');

  try {
    console.log('[1/4] Spawning test MongoDB on port', MONGO_PORT, '...');
    await startMongo();
    console.log('[2/4] Connecting Mongoose to test DB...');
    await mongoose.connect(MONGO_URI);

    // Require app models
    const User = require('./models/User');
    const Resident = require('./models/Resident');
    const Room = require('./models/Room');
    const Bill = require('./models/Bill');
    const Payment = require('./models/Payment');

    // Seed default admin
    const bcrypt = require('bcryptjs');
    const adminPassHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const seededAdmin = await User.create({
      name: 'System Admin',
      email: process.env.ADMIN_EMAIL,
      password: adminPassHash,
      role: 'admin'
    });

    // Start Express server
    console.log('[3/4] Launching Express server on port', TEST_PORT, '...');
    const express = require('express');
    const cors = require('cors');
    const authRoutes = require('./routes/authRoutes');
    const userRoutes = require('./routes/userRoutes');
    const residentRoutes = require('./routes/residentRoutes');
    const roomRoutes = require('./routes/roomRoutes');
    const billRoutes = require('./routes/billRoutes');
    const { protect, authorizeRoles } = require('./middleware/authMiddleware');

    const app = express();
    app.use(cors());
    app.use(express.json());

    app.use('/api/auth', authRoutes);
    app.use('/api/users', protect, authorizeRoles('admin', 'staff'), userRoutes);
    app.use('/api/residents', protect, authorizeRoles('admin', 'staff'), residentRoutes);
    app.use('/api/rooms', protect, authorizeRoles('admin', 'staff'), roomRoutes);
    app.use('/api/bills', protect, authorizeRoles('admin', 'staff', 'resident'), billRoutes);

    await new Promise((resolve) => {
      serverInstance = app.listen(TEST_PORT, resolve);
    });

    console.log('[4/4] Executing test cases...\n');

    // -------------------------------------------------------------
    // Test Category 1: Public Registration Security
    // -------------------------------------------------------------
    console.log('--- Category 1: Admin & Public Registration Security ---');

    // Test 1: Public registration with admin role is rejected
    const regAdminRes = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Attacker User', email: 'attacker@test.com', password: 'password123', role: 'admin' }
    });
    recordTest(
      'Public registration with admin role is rejected',
      regAdminRes.status === 400 && regAdminRes.data.message.includes('Public registration only allows creating resident accounts'),
      `Status: ${regAdminRes.status}, Message: "${regAdminRes.data?.message}"`
    );

    // Test 1b: Public registration with staff role is rejected
    const regStaffRes = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Attacker Staff', email: 'attackerstaff@test.com', password: 'password123', role: 'staff' }
    });
    recordTest(
      'Public registration with staff role is rejected',
      regStaffRes.status === 400,
      `Status: ${regStaffRes.status}`
    );

    // Test 2: Public registration without role creates a resident
    const regRes1 = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Resident One', email: 'resident1@test.com', password: 'password123' }
    });
    const resident1Token = regRes1.data?.token;
    const resident1User = regRes1.data?.user;
    recordTest(
      'Public registration creates resident account by default',
      regRes1.status === 201 && resident1User?.role === 'resident',
      `Status: ${regRes1.status}, Assigned Role: "${resident1User?.role}"`
    );

    // Test 2b: Public registration with role: 'resident' creates a resident
    const regRes2 = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Resident Two', email: 'resident2@test.com', password: 'password123', role: 'resident' }
    });
    const resident2Token = regRes2.data?.token;
    const resident2User = regRes2.data?.user;
    recordTest(
      'Public registration with explicit resident role creates resident',
      regRes2.status === 201 && resident2User?.role === 'resident',
      `Status: ${regRes2.status}, Role: "${resident2User?.role}"`
    );

    // -------------------------------------------------------------
    // Test Category 2: Authentication & Logins
    // -------------------------------------------------------------
    console.log('\n--- Category 2: Admin & Resident Authentication ---');

    // Test 3: Existing admin login works
    const adminLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }
    });
    const adminToken = adminLoginRes.data?.token;
    recordTest(
      'Existing admin login still works',
      adminLoginRes.status === 200 && adminLoginRes.data?.user?.role === 'admin' && !!adminToken,
      `Status: ${adminLoginRes.status}, User Role: "${adminLoginRes.data?.user?.role}"`
    );

    // Test 3b: Resident login works
    const residentLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: 'resident1@test.com', password: 'password123' }
    });
    recordTest(
      'Resident login still works',
      residentLoginRes.status === 200 && residentLoginRes.data?.user?.role === 'resident',
      `Status: ${residentLoginRes.status}, User Role: "${residentLoginRes.data?.user?.role}"`
    );

    // -------------------------------------------------------------
    // Test Category 3: Admin User Creation & Profile Update Security
    // -------------------------------------------------------------
    console.log('\n--- Category 3: Authorized Account Creation & Profile Role Tampering ---');

    // Test 4: Authorized admin can create staff account
    const createStaffRes = await request('/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: 'Hostel Staff', email: 'staff1@test.com', password: 'password123', role: 'staff' }
    });
    const staffId = createStaffRes.data?._id;
    recordTest(
      'Authorized admin can create staff accounts',
      createStaffRes.status === 201 && createStaffRes.data?.role === 'staff',
      `Status: ${createStaffRes.status}, Created Role: "${createStaffRes.data?.role}"`
    );

    // Staff Login
    const staffLoginRes = await request('/auth/login', {
      method: 'POST',
      body: { email: 'staff1@test.com', password: 'password123' }
    });
    const staffToken = staffLoginRes.data?.token;

    // Test 4b: Authorized admin can create admin accounts
    const createAdmin2Res = await request('/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: 'Admin Two', email: 'admin2@test.com', password: 'password123', role: 'admin' }
    });
    recordTest(
      'Authorized admin can create admin accounts',
      createAdmin2Res.status === 201 && createAdmin2Res.data?.role === 'admin',
      `Status: ${createAdmin2Res.status}, Created Role: "${createAdmin2Res.data?.role}"`
    );

    // Test 4c: Staff cannot create accounts
    const staffCreateRes = await request('/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: { name: 'Staff Impostor', email: 'impostor@test.com', password: 'password123', role: 'admin' }
    });
    recordTest(
      'Staff cannot create accounts (403 Forbidden)',
      staffCreateRes.status === 403,
      `Status: ${staffCreateRes.status}`
    );

    // Test 4d: Resident cannot create accounts
    const residentCreateRes = await request('/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: { name: 'Resident Impostor', email: 'impostor2@test.com', password: 'password123', role: 'admin' }
    });
    recordTest(
      'Resident cannot create accounts (403 Forbidden)',
      residentCreateRes.status === 403,
      `Status: ${residentCreateRes.status}`
    );

    // Test 5: Users cannot modify their own role through profile updates
    const residentRoleTamperRes = await request('/auth/profile', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: { role: 'admin' }
    });
    const resident1DbCheck = await User.findById(resident1User.id);
    recordTest(
      'User cannot modify their own role via profile update',
      residentRoleTamperRes.status === 400 && resident1DbCheck.role === 'resident',
      `Status: ${residentRoleTamperRes.status}, DB Role: "${resident1DbCheck.role}"`
    );

    // -------------------------------------------------------------
    // Test Category 4: Billing Authorization and Ownership
    // -------------------------------------------------------------
    console.log('\n--- Category 4: Billing Authorization & Ownership ---');

    // Create room and resident profiles
    const testRoom = await Room.create({
      roomNumber: '101-A',
      block: 'A',
      floor: 1,
      capacity: 2,
      rentAmount: 500
    });

    const resDoc1 = await Resident.create({
      userId: resident1User.id,
      registerNumber: 'REG-001',
      phone: '9876543210',
      department: 'Computer Science',
      year: 3,
      room: testRoom._id,
      status: 'Active'
    });

    const resDoc2 = await Resident.create({
      userId: resident2User.id,
      registerNumber: 'REG-002',
      phone: '9876543211',
      department: 'Mechanical',
      year: 2,
      room: testRoom._id,
      status: 'Active'
    });

    // Admin creates bill for Resident 1
    const createBill1Res = await request('/bills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        resident: resDoc1._id,
        room: testRoom._id,
        roomFee: 500,
        utilityFee: 50,
        serviceFee: 20,
        dueDate: new Date(Date.now() + 86400000).toISOString()
      }
    });
    const bill1 = createBill1Res.data;
    recordTest(
      'Admin can create bills',
      createBill1Res.status === 201 && !!bill1?._id,
      `Status: ${createBill1Res.status}, Total: $${bill1?.totalAmount}`
    );

    // Staff creates bill for Resident 2
    const createBill2Res = await request('/bills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: {
        resident: resDoc2._id,
        room: testRoom._id,
        roomFee: 600,
        dueDate: new Date(Date.now() + 86400000).toISOString()
      }
    });
    const bill2 = createBill2Res.data;
    recordTest(
      'Staff can create bills',
      createBill2Res.status === 201 && !!bill2?._id,
      `Status: ${createBill2Res.status}, Total: $${bill2?.totalAmount}`
    );

    // Resident cannot create bills
    const resCreateBillRes = await request('/bills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        resident: resDoc1._id,
        room: testRoom._id,
        roomFee: 100,
        dueDate: new Date().toISOString()
      }
    });
    recordTest(
      'Resident cannot create bills (403 Forbidden)',
      resCreateBillRes.status === 403,
      `Status: ${resCreateBillRes.status}`
    );

    // Resident cannot edit bills
    const resEditBillRes = await request(`/bills/${bill1._id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: { roomFee: 10 }
    });
    recordTest(
      'Resident cannot edit bills (403 Forbidden)',
      resEditBillRes.status === 403,
      `Status: ${resEditBillRes.status}`
    );

    // Resident cannot delete bills
    const resDeleteBillRes = await request(`/bills/${bill1._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${resident1Token}` },
    });
    recordTest(
      'Resident cannot delete bills (403 Forbidden)',
      resDeleteBillRes.status === 403,
      `Status: ${resDeleteBillRes.status}`
    );

    // Resident can only view their own bills via GET /api/bills
    const res1BillsRes = await request('/bills', {
      headers: { Authorization: `Bearer ${resident1Token}` }
    });
    const res1Bills = res1BillsRes.data;
    const onlyOwnBills = Array.isArray(res1Bills) && res1Bills.every(b => (b.resident?._id || b.resident) === resDoc1._id.toString());
    recordTest(
      'Resident can only view their own bills in GET /bills',
      res1BillsRes.status === 200 && res1Bills.length === 1 && onlyOwnBills,
      `Status: ${res1BillsRes.status}, Count: ${res1Bills?.length}`
    );

    // Resident cannot view another resident's bill by ID (changing ID)
    const res1AccessOtherBillRes = await request(`/bills/${bill2._id}`, {
      headers: { Authorization: `Bearer ${resident1Token}` }
    });
    recordTest(
      "Resident cannot access another resident's bill by changing ID in GET /bills/:id",
      res1AccessOtherBillRes.status === 403,
      `Status: ${res1AccessOtherBillRes.status}`
    );

    // Resident cannot access another resident's bills via GET /bills/resident/:residentId
    const res1AccessOtherResBills = await request(`/bills/resident/${resDoc2._id}`, {
      headers: { Authorization: `Bearer ${resident1Token}` }
    });
    recordTest(
      "Resident cannot access another resident's bills via GET /bills/resident/:id",
      res1AccessOtherResBills.status === 403,
      `Status: ${res1AccessOtherResBills.status}`
    );

    // Resident cannot manually mark any bill as paid
    const resManualPayRes = await request(`/bills/${bill1._id}/pay`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${resident1Token}` }
    });
    recordTest(
      'Resident cannot manually mark bills as paid (403 Forbidden)',
      resManualPayRes.status === 403,
      `Status: ${resManualPayRes.status}`
    );

    // Resident cannot initiate payment for another resident's bill
    const resOtherOrderRes = await request(`/bills/${bill2._id}/create-order`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` }
    });
    recordTest(
      "Resident cannot initiate payment for another resident's bill (403 Forbidden)",
      resOtherOrderRes.status === 403,
      `Status: ${resOtherOrderRes.status}`
    );

    // Resident cannot verify payment for another resident's bill
    const resOtherVerifyRes = await request(`/bills/${bill2._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: 'order_test_dummy',
        razorpay_payment_id: 'pay_test_dummy',
        razorpay_signature: 'dummy_sig'
      }
    });
    recordTest(
      "Resident cannot verify payment for another resident's bill (403 Forbidden)",
      resOtherVerifyRes.status === 403,
      `Status: ${resOtherVerifyRes.status}`
    );

    // -------------------------------------------------------------
    // Test Category 5: Razorpay Payment Verification
    // -------------------------------------------------------------
    console.log('\n--- Category 5: Razorpay Signature & Verification Security ---');

    // Resident 1 creates order for their own bill
    // Mock Razorpay instance orders.create by setting orderId directly on bill for testing
    const testOrderId = `order_test_${Date.now()}`;
    await Bill.findByIdAndUpdate(bill1._id, { razorpayOrderId: testOrderId });

    // Test 11: Mock signature acceptance has been removed
    const mockSigRes = await request(`/bills/${bill1._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: testOrderId,
        razorpay_payment_id: 'mock_pay_12345',
        razorpay_signature: 'mock_sig'
      }
    });
    const bill1DbAfterMock = await Bill.findById(bill1._id);
    recordTest(
      'Mock signature ("mock_sig") is rejected and cannot mark bill as paid',
      mockSigRes.status === 400 && bill1DbAfterMock.paymentStatus === 'Unpaid',
      `Status: ${mockSigRes.status}, Bill Status: "${bill1DbAfterMock.paymentStatus}"`
    );

    // Test 12: Invalid cryptographic signatures are rejected
    const invalidSigRes = await request(`/bills/${bill1._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: testOrderId,
        razorpay_payment_id: 'pay_test_fake123',
        razorpay_signature: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
      }
    });
    const bill1DbAfterInvalid = await Bill.findById(bill1._id);
    recordTest(
      'Invalid Razorpay signatures are cryptographically rejected',
      invalidSigRes.status === 400 && bill1DbAfterInvalid.paymentStatus === 'Unpaid',
      `Status: ${invalidSigRes.status}, Bill Status: "${bill1DbAfterInvalid.paymentStatus}"`
    );

    // Test 13: Order ID mismatch is rejected
    const testPaymentId = `pay_valid_${Date.now()}`;
    const forgedSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`different_order_id|${testPaymentId}`)
      .digest('hex');

    const mismatchOrderRes = await request(`/bills/${bill1._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: 'different_order_id',
        razorpay_payment_id: testPaymentId,
        razorpay_signature: forgedSig
      }
    });
    recordTest(
      'Order ID mismatch is rejected before payment update',
      mismatchOrderRes.status === 400 && mismatchOrderRes.data?.message.includes('Order ID mismatch'),
      `Status: ${mismatchOrderRes.status}, Message: "${mismatchOrderRes.data?.message}"`
    );

    // Test 14: Valid Razorpay test payments are verified and mark bill as paid
    const validPaymentId = `pay_valid_test_${Date.now()}`;
    const validSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${testOrderId}|${validPaymentId}`)
      .digest('hex');

    const validVerifyRes = await request(`/bills/${bill1._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: testOrderId,
        razorpay_payment_id: validPaymentId,
        razorpay_signature: validSignature
      }
    });

    const bill1DbAfterValid = await Bill.findById(bill1._id);
    const paymentRecord = await Payment.findOne({ gatewayPaymentId: validPaymentId });

    recordTest(
      'Valid Razorpay test payment is cryptographically verified and updates bill to Paid',
      validVerifyRes.status === 200 &&
      bill1DbAfterValid.paymentStatus === 'Paid' &&
      bill1DbAfterValid.razorpayPaymentId === validPaymentId &&
      paymentRecord?.status === 'Success',
      `Status: ${validVerifyRes.status}, Bill Status: "${bill1DbAfterValid.paymentStatus}", Payment DB Status: "${paymentRecord?.status}"`
    );

    // Test 15: Duplicate payment processing is prevented (re-paying already paid bill)
    const duplicateBillPayRes = await request(`/bills/${bill1._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: testOrderId,
        razorpay_payment_id: `pay_another_${Date.now()}`,
        razorpay_signature: 'dummy'
      }
    });
    recordTest(
      'Prevent duplicate payment on already paid bill',
      duplicateBillPayRes.status === 400 && duplicateBillPayRes.data?.message.includes('already been paid'),
      `Status: ${duplicateBillPayRes.status}, Message: "${duplicateBillPayRes.data?.message}"`
    );

    // Test 15b: Duplicate payment ID reuse is prevented on another bill
    const bill3 = await Bill.create({
      resident: resDoc1._id,
      room: testRoom._id,
      roomFee: 500,
      dueDate: new Date(),
      razorpayOrderId: 'order_bill3_123'
    });
    const sigReused = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`order_bill3_123|${validPaymentId}`)
      .digest('hex');

    const duplicatePaymentIdRes = await request(`/bills/${bill3._id}/verify-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${resident1Token}` },
      body: {
        razorpay_order_id: 'order_bill3_123',
        razorpay_payment_id: validPaymentId,
        razorpay_signature: sigReused
      }
    });
    recordTest(
      'Prevent duplicate payment ID reuse across bills',
      duplicatePaymentIdRes.status === 400 && duplicatePaymentIdRes.data?.message.includes('already been processed'),
      `Status: ${duplicatePaymentIdRes.status}, Message: "${duplicatePaymentIdRes.data?.message}"`
    );

    // Test 16: Staff/Admin authorized offline payment
    const staffPayRes = await request(`/bills/${bill2._id}/pay`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: { gateway: 'Cash' }
    });
    const bill2DbAfterPay = await Bill.findById(bill2._id);
    recordTest(
      'Authorized staff/admin can record offline payments via PATCH /pay',
      staffPayRes.status === 200 && bill2DbAfterPay.paymentStatus === 'Paid',
      `Status: ${staffPayRes.status}, Payment Status: "${bill2DbAfterPay.paymentStatus}"`
    );

    console.log('\n====================================================');
    const totalPassed = results.filter(r => r.passed).length;
    console.log(`Test Summary: ${totalPassed}/${results.length} PASSED`);
    console.log('====================================================');

    if (totalPassed === results.length) {
      console.log('ALL REMEDIATION TESTS PASSED SUCCESSFULLY!');
    } else {
      console.error('SOME TESTS FAILED!');
      process.exitCode = 1;
    }

  } catch (error) {
    console.error('FATAL TEST ERROR:', error);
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

runAllTests();

