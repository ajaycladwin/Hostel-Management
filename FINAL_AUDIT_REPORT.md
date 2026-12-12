# Complete Project Audit, Automated Testing & Bug Fixing Report

**Project:** HostelPro — MERN Hostel Management System  
**Audit Date:** December 4, 2026  
**Test Environment:** Isolated temporary MongoDB (`mongod` v8.3) + Express 5 REST API + React 19 / Vite 8 frontend build

---

## Executive Summary Table

| Requirement | Initial Status | Fix Applied | Retest Result |
|---|---|---|---|
| **Security** | **PARTIAL** | Added `authorizeRoles('admin', 'staff')` on `PATCH /api/maintenance/:id/status` and `DELETE /api/maintenance/:id`; added resident ownership/field restrictions in `maintenanceController.js`; added null-user guard (`401`) in `authMiddleware.js`; added strict string type validation against NoSQL operator injection in `authController.js`. | **PASS** (29/29 Phase 1 + 11/11 Audit E2E tests passed) |
| **Payment Plans** | **PARTIAL** | Sorted `getPaymentPlanByBill` to prioritize `Active` / latest plans over stale `Cancelled` plans; updated `billController.js` (`createRazorpayOrder`, `verifyRazorpayPayment`, `payBill`) to deduct prior partial payments and automatically settle active payment plans when parent bills are paid directly. | **PASS** (13/13 Payment Plan tests + 1/1 Audit check passed) |
| **Room Change History** | **PASS** | Initial, transfer, and checkout tracking in `RoomHistory` verified; initialized missing `reason: ''` reset state in `Rooms.jsx` allocate modal. | **PASS** (12/12 Room Change History tests passed) |
| **Expense Tracking** | **PARTIAL** | Fixed `exportFinancialSummaryCSV` in `reportController.js` so monthly CSV rows include legacy `Paid` bills without `Payment` records, matching `totalRevenue`; fixed `resetFilters()` in `Expenses.jsx` when clearing search-only filters. | **PASS** (14/14 Phase 3 tests + CSV consistency test passed) |
| **Email Notifications** | **NOT TESTED** *(Live SMTP)* / **PASS** *(Service Logic)* | Verified Nodemailer wrapper, template rendering, error isolation, and preference handling with `jsonTransport`. No live `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` credentials exist in `Backend/.env`. | **NOT TESTED** *(Live external SMTP mailbox delivery)* |
| **SMS Notifications** | **NOT TESTED** *(Live Twilio)* / **PASS** *(Service Logic)* | Verified E.164 phone normalization, template formatting, error handling, and preference gating with injected test client. No live `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN` credentials exist in `Backend/.env`. | **NOT TESTED** *(Live cellular SMS delivery)* |
| **Backup and Recovery** | **PARTIAL** | Added `startScheduledBackups()` runner in `backupService.js` wired into `Backend/server.js` when `BACKUP_SCHEDULE_ENABLED=true`. Verified manual backup, 10-collection integrity checksum, isolated test DB restoration, RBAC (`403`), and retention cleanup. | **PASS** (8/8 Phase 5 tests passed) |
| **Registration** | **FAIL** | Fixed root `dotenv` path resolution in `Backend/server.js`; awaited DB connection before listening; added trimmed empty-name, email regex, password min-length (`>=6`), case-insensitive role, and non-string type validation in `authController.js`; fixed Axios `401` interceptor reload bug on `/login` in `api.js`; fixed newly registered resident `404` on `/api/maintenance` and dashboard `residentId` query mismatch. | **PASS** (11/11 Audit E2E tests passed) |

---

## 1. Exact Bugs Discovered & Fixes Applied

### A. Phase 7 — Registration & Post-Registration Investigation

1. **Root Startup `.env` Failure (`Backend/server.js`)**
   - **Symptom:** Running `npm start` (`node Backend/server.js`) from the repository root loaded 0 environment variables (`injected env (0) from .env`) and crashed immediately with `FATAL ERROR: MONGO_URI environment variable is not defined.`
   - **Root Cause:** `require('dotenv').config()` searched `process.cwd()` (the workspace root) instead of `Backend/.env`.
   - **Fix:** Updated `Backend/server.js` to load `require('dotenv').config({ path: path.join(__dirname, '.env') })`. Verified startup from workspace root loads `Backend/.env` properly.

2. **Server Listening Before MongoDB Connection (`Backend/server.js`)**
   - **Symptom:** `app.listen(PORT)` executed before `connectDB()` resolved, allowing requests to hit Mongoose while disconnected (plus local `mongod` on port `27017` is not running by default on the host, causing connection timeouts).
   - **Fix:** Moved `app.listen(PORT)` inside `connectDB().then(...)` after initial admin seeding completes.

3. **Backend Registration Validation & Crash Bugs (`Backend/controllers/authController.js`)**
   - **Bugs Found During Live Testing:**
     - Sending `{ name: "   ", email: "...", password: "..." }` passed `!name` and crashed `User.create()` with a Mongoose `ValidationError` returning **HTTP 500** (`User validation failed: name: Path 'name' is required.`).
     - Sending non-string inputs (e.g., NoSQL query object `{ email: { "$ne": "" } }`) threw `TypeError: email.toLowerCase is not a function` (**HTTP 500**) in both `register` and `login`.
     - Invalid emails (e.g., `"notanemail"`) and short passwords (`"12"`) succeeded with **HTTP 201 Created** on the backend.
     - Role check was case-sensitive against `'resident'` and didn't guard non-string `role` payloads.
   - **Fix:** Enforced `typeof === 'string'` checks, `.trim()`, email format regex (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`), minimum 6-character password check, case-insensitive `'resident'` role enforcement, and `400` error mapping for Mongoose `ValidationError` / `11000`.

4. **Axios 401 Interceptor Page-Reload Bug (`Frontend/src/services/api.js`)**
   - **Bug:** The response interceptor unconditionally executed `window.location.href = '/login'` on every `401` response — including failed login attempts while already on `/login`, wiping out the error alert (`"Invalid email or password"`) via hard refresh.
   - **Fix:** Added `if (window.location.pathname !== '/login')` guard before redirecting.

5. **Frontend Registration Form Hygiene (`Frontend/src/pages/Login.jsx`)**
   - **Bug:** `validateRegistration` allowed whitespace-only names (`!regFullName`), left unused `regRole` state, and omitted `type="button"` on the `"Create Account"` trigger.
   - **Fix:** Added `.trim()` validation and payload sanitization, cleaned up unused `regRole` state, cleared stale error banners when opening the modal, and added `type="button"`.

6. **Post-Registration Resident Experience (`maintenanceController.js`, `reportController.js`, `Dashboard.jsx`)**
   - **Bugs:**
     - Newly registered residents have a `User` account without an admin-assigned `Resident` record yet. Calling `GET /api/maintenance` returned **HTTP 404** (`"Resident profile not found"`), breaking the Maintenance page.
     - `reportController.js` (`getDashboardStats`) queried `Maintenance.find({ residentId: req.user._id })` using a non-existent field (`residentId` instead of `resident`), always returning `[]` for residents.
     - `Dashboard.jsx` rendered Admin-only cards (`Total Residents`, `Total Revenue`, etc.) with blank/undefined values for residents and had Quick Action buttons (`Add Resident`, `Allocate Room`, `Raise Maintenance`, `Generate Bill`) with no `onClick` handlers.
   - **Fix:** `getAllMaintenance` now returns `[]` (`200 OK`) when no `Resident` profile exists; `getDashboardStats` resolves `Resident` by `userId` and queries `{ resident: residentDoc._id }`; `Dashboard.jsx` filters cards/actions by role and wires `navigate(...)` handlers.

---

### B. Security, Payment Plans, Reports & Backup Bugs Fixed

7. **CRITICAL: Missing Role & Ownership Enforcement on Maintenance Routes (`Backend/routes/maintenanceRoutes.js`, `Backend/controllers/maintenanceController.js`)**
   - **Bug:** `PATCH /api/maintenance/:id/status`, `DELETE /api/maintenance/:id`, `PUT /api/maintenance/:id`, and `GET /api/maintenance/:id` lacked role and ownership checks. Any authenticated `resident` could change ticket statuses to `Completed`, delete any ticket, or read other residents' tickets.
   - **Fix:** Added `authorizeRoles('admin', 'staff')` to `PATCH /:id/status` and `DELETE /:id`, enforced resident ownership checks on `GET /:id` and `PUT /:id`, and stripped `status`/`assignedTo`/`resident` fields from resident `PUT` requests.

8. **Deleted User JWT Crash (`Backend/middleware/authMiddleware.js`)**
   - **Bug:** `protect` fetched `User.findById(decoded.id)` and called `next()` even when `req.user` was `null`, causing `500` crashes on endpoints without `authorizeRoles` (e.g., `/api/auth/profile`).
   - **Fix:** Added `if (!req.user) return res.status(401).json({ message: 'Not authorized, user not found' });`.

9. **Payment Plan Query Priority & Partial Bill Settlement (`Backend/controllers/paymentPlanController.js`, `Backend/controllers/billController.js`)**
   - **Bugs:** `getPaymentPlanByBill` returned stale `Cancelled` plans instead of newer `Active` plans; paying a `Partially Paid` bill via `/bills/:id/create-order` charged the original `totalAmount` instead of the remaining balance and left the active `PaymentPlan` open.
   - **Fix:** Sorted `getPaymentPlanByBill` by `{ status: 1, createdAt: -1 }`; updated `billController.js` to subtract prior `Success` payments from `bill.totalAmount` and auto-complete active payment plans upon full bill settlement.

10. **Financial Summary CSV Mismatch & Expense Filter Reset (`Backend/controllers/reportController.js`, `Frontend/src/pages/Expenses.jsx`)**
    - **Bugs:** `exportFinancialSummaryCSV` included legacy `Paid` bills in the `TOTAL / OVERALL` row (`getVerifiedRevenue`), but omitted `monthlyLegacyBills` from per-month rows. In `Expenses.jsx`, clearing a search-only filter via `resetFilters()` did not trigger `fetchData()`.
    - **Fix:** Added `monthlyLegacyBills` aggregation to `exportFinancialSummaryCSV` and added immediate `fetchData(overrides)` execution in `Expenses.jsx`.

11. **Missing Backup Scheduler Runner (`Backend/services/backupService.js`, `Backend/server.js`)**
    - **Bug:** `BACKUP_SCHEDULE_ENABLED` was documented in `.env.example` and `README.md`, but no scheduler existed in `server.js`.
    - **Fix:** Implemented `startScheduledBackups()` in `backupService.js` and invoked it at server startup.

12. **Minor Controlled Input Warning (`Frontend/src/pages/Rooms.jsx`)**
    - **Bug:** Opening the Allocate modal reset `allocateData` without `reason: ''`, leaving the `reason` input undefined.
    - **Fix:** Reset `allocateData` to `{ roomId: room._id, residentId: '', reason: '' }`.

---

## 2. Files Modified / Added During Audit & Remediation

### Backend
- `Backend/server.js` — Fixed `.env` path resolution, deferred `listen()` until DB connected, started scheduled backup runner.
- `Backend/middleware/authMiddleware.js` — Rejected tokens for deleted/missing users with `401`.
- `Backend/controllers/authController.js` — Hardened registration & login validation (types, whitespace, email regex, password length, case-insensitive role, `400` error mapping).
- `Backend/routes/maintenanceRoutes.js` — Enforced `authorizeRoles('admin', 'staff')` on status updates and deletions.
- `Backend/controllers/maintenanceController.js` — Returned `[]` for new residents without profiles; enforced ownership & restricted field updates.
- `Backend/controllers/reportController.js` — Fixed resident maintenance lookup (`resident` vs `residentId`); aligned CSV monthly rows with legacy paid bill revenue.
- `Backend/controllers/paymentPlanController.js` — Prioritized `Active` / latest plan in `getPaymentPlanByBill`.
- `Backend/controllers/billController.js` — Handled partial-payment balance deduction and active payment plan completion on direct bill settlement.
- `Backend/services/backupService.js` — Added `startScheduledBackups()`.
- `Backend/package.json` — Added `test:audit` and wired it into `test:all`.
- `Backend/test_audit_e2e.js` — Added automated E2E regression suite for Registration, Maintenance RBAC, Auth Middleware, CSV consistency, and Payment Plan prioritization.

### Frontend
- `Frontend/src/services/api.js` — Prevented `401` interceptor reload loop when already on `/login`.
- `Frontend/src/pages/Login.jsx` — Trimmed inputs in validation/submission, removed unused `regRole`, added `type="button"` on modal trigger.
- `Frontend/src/pages/Dashboard.jsx` — Fixed resident card visibility, wired Quick Action navigation, fixed `recentMaintenance` rendering.
- `Frontend/src/pages/Rooms.jsx` — Initialized `reason: ''` in `allocateData` reset.
- `Frontend/src/pages/Expenses.jsx` — Fixed `resetFilters()` reload when only search term was active.

---

## 3. Tests Executed and Results

All automated backend tests were executed after the final edits using `npm --prefix Backend run test:all` against isolated temporary MongoDB processes (ports `27094`–`27099`, leaving production data untouched), followed by the Vite production build (`npm --prefix Frontend run build`):

| Test Suite / Command | Passed / Total | Result | Details |
|---|---|---|---|
| **Phase 1 Security Remediation** (`node test_remediation.js`) | **29 / 29** | **PASS** | Public registration blocks admin/staff, admin privileged user creation, profile role lock, bcrypt/JWT auth, resident billing isolation (`403`), cryptographic HMAC SHA-256 Razorpay verification, mock/invalid signature rejection (`400`), duplicate payment prevention (`400`), offline payment recording. |
| **Phase 2 Payment Plans & Room History** (`node test_phase2.js`) | **25 / 25** | **PASS** | Plan creation, installment split precision (`$333.33 + $333.33 + $333.34 = $1000`), duplicate active plan rejection, ownership checks (`403`), installment Razorpay verification, parent bill `Partially Paid` -> `Paid` updates, initial room allocation, transfer, checkout history preservation, occupancy counts, over-capacity rejection (`400`). |
| **Phase 3 Expense Tracking & Reports** (`node test_phase3.js`) | **14 / 14** | **PASS** | Expense CRUD across categories, invalid negative/zero amount rejection, RBAC (`403` for staff/resident), verified-only revenue (`$450` vs excluded unpaid `$500` & failed `$300`), net profit (`$50`), category/date filters, CSV exports (`/expenses/export/csv` & `/reports/financial-summary/csv`). |
| **Phase 4 Multi-Channel Notifications** (`node test_phase4.js`) | **14 / 14** | **PASS** *(In-App + Unit Harness)* | In-app notifications (`GET`, `PATCH /read`), idempotency (`eventId`), preference opt-out (`disabled`), provider-failure data isolation, bill/payment/maintenance/room event triggers. Email/SMS services tested via `nodemailer` `jsonTransport` and injected test Twilio client. |
| **Phase 5 Database Backup & Recovery** (`node test_phase5.js`) | **8 / 8** | **PASS** | Full 10-collection Gzip backup + SHA-256 checksum, integrity verify endpoint, restoration to separate test DB (`hostel_phase5_restore_verify_*`), restored data verification, `403` RBAC for staff/residents, active DB overwrite guard, expired retention purge, sole-backup delete guard. |
| **Phase 7 & 8 Audit & Registration E2E** (`node test_audit_e2e.js`) | **11 / 11** | **PASS** | Resident registration normalization + JWT (`201`), duplicate email (`400`), whitespace/bad email/short password/NoSQL injection (`400`), login after registration (`200`), admin/Admin/staff public registration rejection (`400`), post-registration resident API flow (`200`), deleted-user JWT rejection (`401`), maintenance RBAC & ownership (`403`), resident dashboard recent maintenance, legacy Paid bill CSV consistency, active plan priority. |
| **Root Server Startup Check** (`node Backend/server.js`) | **1 / 1** | **PASS** | Verified `Backend/.env` loads from workspace root, connects to MongoDB, seeds default admin, and listens on configured port. |
| **Frontend Production Build** (`npm --prefix Frontend run build`) | **PASS** | **PASS** | `vite build` transformed 2,457 modules cleanly into `Frontend/dist/` in `1.39s` (`0` build errors). |
| **Frontend ESLint Check** (`npm --prefix Frontend run lint`) | **FAIL (Non-blocking)** | **PARTIAL** | Ran prior to final edits: 69 lint findings (64 errors, 5 warnings — primarily `no-unused-vars` and `react-hooks/set-state-in-effect`). Does not block `vite build`, but should be cleaned up for strict CI linting. |

**Total Automated Backend & Integration Tests Passing:** **101 / 101 (100%)**

---

## 4. Tests Not Executed & Integrations Requiring Credentials

1. **Live SMTP Email Delivery (`NOT TESTED`)**
   - **Reason:** `Backend/.env` does not contain live `SMTP_HOST`, `SMTP_USER`, or `SMTP_PASS` credentials. Service delivery logic and template formatting were validated using Nodemailer `jsonTransport`, while unconfigured fallback (`status: "unconfigured"`) was verified directly.
2. **Live Twilio Cellular SMS Delivery (`NOT TESTED`)**
   - **Reason:** `Backend/.env` does not contain live `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, or `TWILIO_PHONE_NUMBER` credentials. Phone validation, E.164 normalization, and template dispatch were verified using an injected test client, and unconfigured handling (`status: "unconfigured"`) was verified directly.
3. **Live Razorpay Checkout Gateway (`PARTIAL — Local Cryptographic Verification Only`)**
   - **Reason:** `Backend/.env` contains placeholder test keys (`rzp_test_sec_demo12345`). End-to-end HMAC SHA-256 signature verification, order mismatch rejection, mock signature rejection, and duplicate payment guards were fully tested locally. Calling `api.razorpay.com` (`instance.orders.create`) and completing the hosted Razorpay checkout widget require active Razorpay Test Mode API keys from the Razorpay Dashboard.
4. **Live Chrome Browser Automation (`NOT TESTED`)**
   - **Reason:** Attempting to run browser E2E checks via Chrome DevTools failed because Chrome was not running with remote debugging enabled (`DevToolsActivePort` ENOENT). Registration, login, and error handling were verified via real HTTP/API integration tests and Vite production compilation.

---

## 5. Remaining Limitations & Recommendations

1. **Local MongoDB Daemon Requirement:** `Backend/.env` targets `mongodb://127.0.0.1:27017/hostelpro`, which requires a running local `mongod` service (currently stopped on the workstation) or a configured MongoDB Atlas `MONGO_URI` before starting the app manually.
2. **ESLint Cleanup:** `Frontend` has 69 pre-existing ESLint rule violations (`no-unused-vars` and `react-hooks/set-state-in-effect` under ESLint v10 / React Hooks v7). Cleaning these up is recommended if deploying with a lint gate.
3. **Frontend Bundle Size Warning:** Vite reports a chunk size warning (`880.49 kB` minified JS). Route-level lazy loading (`React.lazy`) can reduce initial bundle size.
4. **Backup Storage on Ephemeral Hosts:** In containerized/ephemeral cloud hosts (e.g., Render free tier), local `./backups` storage resets on redeploy; attach a persistent disk or external object storage for production backups.

---

## 6. Evaluator Resubmission Readiness

**Verdict: READY FOR EVALUATOR RESUBMISSION** (with production/staging environment variables supplied for external third-party providers).

- All core application features, security controls, role-based access restrictions, cryptographic Razorpay verification, payment plans, room change history, expense tracking, financial reporting/CSV exports, backup/restore workflows, and public resident registration have been **fixed and verified passing 101/101 automated tests** alongside a **clean Vite production build**.
- External third-party integrations (SMTP Email, Twilio SMS, live Razorpay Checkout) are properly isolated, fail safely without corrupting database transactions, and are accurately documented as requiring valid environment credentials.
