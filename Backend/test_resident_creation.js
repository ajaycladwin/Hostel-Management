/**
 * Resident Creation Bug Fix Verification Suite
 * Verifies root causes of "Server error. Please try again later." on resident creation/edit
 * and tests RBAC, validation, duplicates, DB persistence, and existing data preservation.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const mongoose = require('mongoose');

process.env.PORT = '5092';
process.env.JWT_SECRET = 'testresidentbugjwtsecret123456789012!';
process.env.ADMIN_EMAIL = 'admin_resbug@test.com';
process.env.ADMIN_PASSWORD = 'password123';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_PORT = 5092;
const MONGO_PORT = 27092;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/hostel_res_bug_${Date.now()}`;
process.env.MONGO_URI = MONGO_URI;

const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let mongodProc = null;
let serverInstance = null;
const tempDbDir = path.join(os.tmpdir(), `hostel_resbug_mongo_${Date.now()}`);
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
  let data = null;
  try { data = await res.json(); } catch {}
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

async function runTests() {
  console.log('====================================================');
  console.log('Starting Resident Creation Bug Verification Suite');
  console.log('====================================================\n');

  try {
    await startMongo();
    await mongoose.connect(MONGO_URI);

    const User = require('./models/User');
    const Resident = require('./models/Resident');
    const bcrypt = require('bcryptjs');

    const passHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
    const adminUser = await User.create({
      name: 'Admin User',
      email: process.env.ADMIN_EMAIL,
      password: passHash,
      role: 'admin'
    });
    const staffUser = await User.create({
      name: 'Staff User',
      email: 'staff_resbug@test.com',
      password: passHash,
      role: 'staff'
    });
    const existingResUser = await User.create({
      name: 'Existing Resident',
      email: 'existing_res@test.com',
      password: passHash,
      role: 'resident'
    });
    const newResUser1 = await User.create({
      name: 'New Student One',
      email: 'student_one@test.com',
      password: passHash,
      role: 'resident'
    });
    const newResUser2 = await User.create({
      name: 'New Student Two',
      email: 'student_two@test.com',
      password: passHash,
      role: 'resident'
    });

    // Existing resident record that must stay unaffected
    const existingResident = await Resident.create({
      userId: existingResUser._id,
      registerNumber: 'REG-EXIST-001',
      phone: '+15550000001',
      department: 'Mechanical Engineering',
      year: 3,
      status: 'Active'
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

    await new Promise((resolve) => {
      serverInstance = app.listen(TEST_PORT, resolve);
    });

    const adminLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }
    });
    const staffLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: 'staff_resbug@test.com', password: process.env.ADMIN_PASSWORD }
    });
    const resLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: 'existing_res@test.com', password: process.env.ADMIN_PASSWORD }
    });

    const adminHeaders = { Authorization: `Bearer ${adminLogin.data.token}` };
    const staffHeaders = { Authorization: `Bearer ${staffLogin.data.token}` };
    const resHeaders = { Authorization: `Bearer ${resLogin.data.token}` };

    // 1. RBAC: Unauthenticated & Resident blocked, Admin/Staff authorized
    const unauthRes = await request('/residents', {
      method: 'POST',
      body: { userId: newResUser1._id, registerNumber: 'REG-UNAUTH', phone: '1234567890', department: 'CS', year: 1 }
    });
    const residentRoleRes = await request('/residents', {
      method: 'POST',
      headers: resHeaders,
      body: { userId: newResUser1._id, registerNumber: 'REG-FORBID', phone: '1234567890', department: 'CS', year: 1 }
    });
    recordTest(
      '1. RBAC enforced on POST /api/residents (401 unauthenticated, 403 resident)',
      unauthRes.status === 401 && residentRoleRes.status === 403,
      `Unauth: ${unauthRes.status}, Resident: ${residentRoleRes.status}`
    );

    // 2. Successful resident creation (Admin) & persistence in API + MongoDB
    const createSuccessRes = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        userId: newResUser1._id.toString(),
        registerNumber: '  REG-2026-101  ',
        phone: '+1 555 234 5678',
        department: 'Computer Science',
        year: 1,
        guardianName: 'Parent One',
        status: 'Active'
      }
    });
    const listRes = await request('/residents', { headers: adminHeaders });
    const dbRecord = await Resident.findById(createSuccessRes.data?._id);
    const inList = Array.isArray(listRes.data) && listRes.data.some(r => r.registerNumber === 'REG-2026-101');

    recordTest(
      '2. Admin successfully creates resident, appears in GET /api/residents and MongoDB',
      createSuccessRes.status === 201 &&
      createSuccessRes.data?.registerNumber === 'REG-2026-101' &&
      inList &&
      Boolean(dbRecord) &&
      dbRecord.year === 1,
      `Status: ${createSuccessRes.status}, InList: ${inList}, DB ID: ${dbRecord?._id}`
    );

    // 3. Staff can create a resident
    const staffCreateRes = await request('/residents', {
      method: 'POST',
      headers: staffHeaders,
      body: {
        userId: newResUser2._id.toString(),
        registerNumber: 'REG-2026-102',
        phone: '+15552349999',
        department: 'Electronics',
        year: '2',
        status: 'Active'
      }
    });
    recordTest(
      '3. Staff can create a resident with numeric string year ("2")',
      staffCreateRes.status === 201 && staffCreateRes.data?.year === 2,
      `Status: ${staffCreateRes.status}, Year: ${staffCreateRes.data?.year}`
    );

    // 4. Duplicate registerNumber rejected with 400 (case-insensitive)
    const freshUser = await User.create({
      name: 'Fresh User',
      email: 'fresh_res@test.com',
      password: passHash,
      role: 'resident'
    });
    const dupRegRes = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        userId: freshUser._id.toString(),
        registerNumber: 'reg-2026-101',
        phone: '9998887776',
        department: 'CS',
        year: 1
      }
    });
    recordTest(
      '4. Duplicate registerNumber rejected with 400 meaningful message (never 500)',
      dupRegRes.status === 400 && dupRegRes.data?.message?.toLowerCase().includes('already exists'),
      `Status: ${dupRegRes.status}, Message: "${dupRegRes.data?.message}"`
    );

    // 5. Duplicate userId profile rejected with 400
    const dupUserRes = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: {
        userId: newResUser1._id.toString(),
        registerNumber: 'REG-2026-999',
        phone: '9998887776',
        department: 'CS',
        year: 1
      }
    });
    recordTest(
      '5. Duplicate resident profile for same userId rejected with 400',
      dupUserRes.status === 400 && dupUserRes.data?.message?.toLowerCase().includes('already exists'),
      `Status: ${dupUserRes.status}, Message: "${dupUserRes.data?.message}"`
    );

    // 6. Invalid year values ("1st", "abc", 0) rejected with 400 meaningful error (NOT 500)
    const badYear1 = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: { userId: freshUser._id.toString(), registerNumber: 'REG-BAD-Y1', phone: '1234567890', department: 'CS', year: '1st' }
    });
    const badYear2 = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: { userId: freshUser._id.toString(), registerNumber: 'REG-BAD-Y2', phone: '1234567890', department: 'CS', year: 0 }
    });
    recordTest(
      '6. Non-numeric / out-of-range year ("1st", 0) rejected with 400 meaningful message (NOT 500)',
      badYear1.status === 400 && badYear2.status === 400 && badYear1.data?.message?.includes('Year'),
      `year="1st": ${badYear1.status} ("${badYear1.data?.message}"), year=0: ${badYear2.status}`
    );

    // 7. Invalid / missing / whitespace required fields & bad userId rejected cleanly (NOT 500)
    const wsPhone = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: { userId: freshUser._id.toString(), registerNumber: 'REG-WS-P', phone: '   ', department: 'CS', year: 1 }
    });
    const badUserId = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: { userId: 'invalid-id', registerNumber: 'REG-BAD-U', phone: '1234567890', department: 'CS', year: 1 }
    });
    const nonExistentUserId = await request('/residents', {
      method: 'POST',
      headers: adminHeaders,
      body: { userId: new mongoose.Types.ObjectId().toString(), registerNumber: 'REG-NO-U', phone: '1234567890', department: 'CS', year: 1 }
    });
    recordTest(
      '7. Whitespace fields & invalid/missing userId return 400/404 meaningful messages (NOT 500)',
      wsPhone.status === 400 && badUserId.status === 400 && nonExistentUserId.status === 404,
      `wsPhone: ${wsPhone.status}, badUserId: ${badUserId.status}, missingUser: ${nonExistentUserId.status}`
    );

    // 8. Existing resident record remains completely intact and unaffected
    const existingAfter = await Resident.findById(existingResident._id);
    const totalCount = await Resident.countDocuments();
    recordTest(
      '8. Existing resident records remain intact and unaffected',
      Boolean(existingAfter) &&
      existingAfter.registerNumber === 'REG-EXIST-001' &&
      existingAfter.department === 'Mechanical Engineering' &&
      existingAfter.year === 3 &&
      totalCount === 3,
      `Total Residents: ${totalCount}, Existing Reg: ${existingAfter?.registerNumber}`
    );

    console.log('\n====================================================');
    const passedCount = results.filter(r => r.passed).length;
    console.log(`Resident Creation Verification Summary: ${passedCount}/${results.length} PASSED`);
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

runTests();
