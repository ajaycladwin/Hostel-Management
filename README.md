# 🏢 HostelPro - Hostel Management System

[![Node.js Version](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React Version](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC?logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Express.js](https://img.shields.io/badge/Express.js-5-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_8-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![Tests Passing](https://img.shields.io/badge/Tests-90%2F90%20Passed-brightgreen.svg)](https://github.com/ajaycladwin/Hostel-Management)
[![License: ISC](https://img.shields.io/badge/License-ISC-yellow.svg)](https://opensource.org/licenses/ISC)

**HostelPro** is an enterprise-grade, responsive full-stack hostel management platform engineered with **Node.js**, **Express 5**, **MongoDB (Mongoose 8)**, and **React 19 (Vite 8 + Tailwind CSS v4)**. Designed for hostel administrators, wardens, staff, and student residents, it streamlines room allocation, resident onboarding, room change history, maintenance tracking, billing, flexible installment payment plans, expense management, financial reporting, multi-channel notifications (In-App, Email, SMS), automated data backups, and an internal academic payment simulation.

---

## 📑 Table of Contents

- [Key Features](#-key-features)
- [System Architecture & Roles](#-system-architecture--roles)
- [Tech Stack](#-tech-stack)
- [Project Directory Structure](#-project-directory-structure)
- [Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Quick Start (Root Monorepo Scripts)](#option-a-quick-start-recommended)
  - [Manual Setup (Separate Terminals)](#option-b-manual-setup)
  - [Docker Setup](#option-c-docker-compose-setup)
- [Quality Assurance & Automated Testing](#-quality-assurance--automated-testing)
- [Environment Configuration](#-environment-configuration)
- [Default Login Credentials](#-default-login-credentials)
- [REST API Endpoints Reference](#-rest-api-endpoints-reference)
- [Production Deployment](#-production-deployment)
- [License](#-license)

---

## ✨ Key Features

### 📊 Executive Dashboard & Analytics
- **Occupancy Tracking**: Real-time visualization of total, occupied, and vacant rooms and beds.
- **Financial Analytics**: Monthly collection trends, pending dues, total expenses, and calculated net profit/loss.
- **Maintenance Overview**: Real-time counts of open, pending, in-progress, and resolved service requests.
- **Activity Feed**: Audit trail of recent check-ins, allocations, checkouts, and completed transactions.

### 🛏️ Room & Bed Management with Room Change History
- **Room Registry**: Add and manage rooms with room numbers, floor numbers, block letters, room categories, and monthly rent.
- **Bed-Level Allocation**: Assign residents to specific rooms with vacancy validation, ensuring occupancy never exceeds capacity.
- **Room Change Tracking**: Every allocation, checkout, transfer, or departure is immutably logged into the `RoomHistory` collection with previous/new room details, action types, timestamps, and optional notes.
- **Audit Views**: Dedicated modal dialogs to inspect room-specific history and individual resident relocation records.

### 👤 Resident Management
- **Resident Directory**: Profiles containing personal info, contact numbers, email, register numbers, department, year, guardian details, and emergency contacts.
- **Room Association**: Direct linking between resident profiles and their allocated rooms with room occupancy counters.
- **Status Lifecycle**: Track active vs. checked-out residents with automatic bed vacancy updates upon checkout.

### 💳 Billing, Internal Payment Simulation & Installment Plans
- **Invoice Generation**: Create monthly rent, utility, and mess invoices for residents with due dates.
- **Internal Payment Simulation**: Residents can record partial or full bill payments; the backend validates ownership, balance, and unique request keys.
- **Duplicate Payment Protection**: Prevents double-processing of payments for already settled invoices or installments.
- **Flexible Installment Payment Plans**:
  - Connect payment plans to unpaid or partially paid bills.
  - Choose between 2 to 6 installments with monthly or bi-weekly due dates.
  - Automated equal distribution of installment amounts with cent/paisa rounding safety.
  - Installment statuses (`pending`, `paid`, `overdue`) with academic payment simulation support.
  - Automatic bill completion once all installments are paid.

### 💸 Expense Management & Financial Reporting
- **Categorized Expense Logging**: Track operating costs across 8 categories: `Maintenance`, `Electricity`, `Water`, `Staff Salary`, `Mess & Food`, `Internet`, `Cleaning`, and `Miscellaneous`.
- **Receipt & Reference Tracking**: Optional voucher/receipt numbers, payment methods (Cash, Bank Transfer, UPI, Cheque), and creator references.
- **Comprehensive Financial Reports**:
  - Total collected revenue (strictly excluding unpaid or cancelled bills).
  - Total operational expenses.
  - Net Profit / Loss calculation (`Revenue - Expenses`).
  - Breakdown of expenses by category with percentage distribution.
  - Monthly financial trend comparison with interactive Recharts visualizations.

### 🔔 Multi-Channel Notification Integration
- **Unified Notification Orchestrator**: Triggers notifications across in-app, email, and SMS channels simultaneously.
- **In-App Alerts**: Stored in MongoDB with unread counters, notification types, and read state toggles.
- **Email Notifications**: Integrated with **Nodemailer** supporting standard SMTP servers (Gmail, SendGrid, Amazon SES, Brevo) with styled HTML templates and plain-text fallbacks.
- **SMS Notifications**: Integrated with **Twilio** supporting E.164 phone number normalization and instant SMS dispatch.
- **Notification history**: Admins can view channel delivery results from the Notifications page; residents can view only their own in-app notification feed. Recipient addresses are masked in administrator history.
- **Due reminders**: A MongoDB-backed, idempotent reminder scan runs on startup and at a configurable interval. Persistent event IDs prevent duplicate reminders after restarts or across backend instances. SMS test mode never sends an SMS.
- **Triggered Events**:
  - Room allocation and room transfers.
  - New invoice generation and due date reminders.
  - Payment confirmations and installment payment receipts.
  - Maintenance ticket status updates and resolutions.

### Database Backup & Restore
- **Complete MongoDB snapshot**: all non-system collections are discovered from the connected database; records and index definitions are stored as BSON inside a gzip archive.
- **Integrity and access control**: archives have SHA-256 checksums and are available only through authenticated admin APIs.
- **Restore protection**: validate archive structure and checksum, require explicit overwrite confirmation, and create a safety backup before replacing active database collections.
- **Storage**: local archives are written to `BACKUP_DIR` (default `Backend/backups`). Container filesystems may be ephemeral; configure persistent storage or routinely download archives to durable off-host storage.
- **Limitations**: backup/restore currently buffers the database archive in backend memory. Size backups to available memory and disk; external object storage and encryption at rest are not configured by this feature.
### 🛡️ Role-Based Access Control (RBAC) & Security Hardening
- **Strict Registration Security**: Public registration is hard-restricted to the `resident` role. Attempts to register with `admin` or `staff` roles return HTTP 403.
- **Privileged User Creation**: Only authenticated administrators can create `admin` or `staff` accounts via `/api/users`.
- **Profile Integrity**: Role manipulation through profile update endpoints (`/api/auth/profile`) is blocked.
- **Resident Billing Isolation**: Residents can only query their own bills and invoices. Residents are forbidden from creating, modifying, deleting, or manually marking bills as paid.
- **Cryptographic Security**: Passwords hashed with `bcryptjs` (salt rounds: 10), stateless session management via `jsonwebtoken` (JWT), and backend validation and idempotent payment recording.
- **Security-First Environment**: Sensitive database backups (`backups/`), credentials, and `.env` files are excluded from Git.

---

## 👥 System Architecture & Roles

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                                HostelPro                                  │
└─────────────────────┬───────────────────────────────┬─────────────────────┘
                      │                               │
              ┌───────▼────────┐             ┌────────▼────────┐
              │ Admin / Staff  │             │    Resident     │
              └───────┬────────┘             └────────┬────────┘
                      │                               │
  • Analytics Dashboard & KPIs          • Assigned Room Information
  • Room Allocation & Room History      • Submit Maintenance Tickets
  • Resident Records Management         • View Invoices & Due Dates
  • Maintenance Ticket Queue            • Record Rent Payment
  • Invoicing & Payment Plans           • Pay Flexible Installment Plans
  • Expense Management & Reports        • View Room Change History
  • Database Backup & Restoration       • Multi-channel Notifications
```

---

## 💻 Tech Stack

### Frontend
- **Framework**: React 19 + Vite 8
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`)
- **Routing**: React Router DOM v7
- **Icons**: Lucide React
- **Data Visualization**: Recharts
- **HTTP Client**: Axios (Centralized API service with JWT interceptors)

### Backend
- **Runtime**: Node.js (>= 18.0.0)
- **Framework**: Express.js 5
- **Database & ODM**: MongoDB & Mongoose 8
- **Authentication**: JSON Web Tokens (`jsonwebtoken`) & `bcryptjs`
- **Payments**: Internal academic simulation with UPI, Card, or Net Banking method labels; no banking credentials are collected
- **Email Delivery**: Nodemailer (SMTP transport)
- **SMS Delivery**: Twilio REST API
- **Backup Engine**: MongoDB BSON serialization, Gzip compression, SHA-256 integrity checks, and optional 24-hour in-process scheduling
- **Cross-Origin Security**: CORS dynamic origin allowlisting

### DevOps & Containerization
- **Docker**: Multi-stage Dockerfiles for backend API and frontend Nginx
- **Docker Compose**: Orchestrated stack for MongoDB, Backend API, and Frontend
- **Cloud Configurations**: Ready for Render (`render.yaml`), Vercel (`vercel.json`), Netlify (`netlify.toml`), and MongoDB Atlas

---

## 📁 Project Directory Structure

```text
Hostel-Management/
├── Backend/                       # Express 5 REST API
│   ├── config/                    # Database connection (Mongoose)
│   ├── controllers/               # Business logic & route handlers
│   │   ├── authController.js      # Auth & public registration security
│   │   ├── backupController.js    # Backup & restoration management
│   │   ├── billController.js      # Billing, invoices and authorized offline payment recording
│   │   ├── expenseController.js   # Operational expense management
│   │   ├── maintenanceController.js # Maintenance ticketing & notifications
│   │   ├── notificationController.js# In-app notification retrieval
│   │   ├── paymentPlanController.js# Installment payment plans & verification
│   │   ├── reportController.js    # Financial analytics & occupancy reports
│   │   ├── residentController.js  # Resident directory & room history
│   │   ├── roomController.js      # Room allocation & change logging
│   │   └── userController.js      # Privileged user management (Admin-only)
│   ├── middleware/                # JWT verification & role authorization
│   ├── models/                    # MongoDB schemas (User, Room, Bill, Expense, etc.)
│   ├── routes/                    # Express route definitions
│   ├── services/                  # Business & integration services
│   │   ├── backupService.js       # BSON archive, validation, and database restore engine
│   │   ├── emailService.js        # Nodemailer SMTP email dispatcher
│   │   ├── notificationService.js # Multi-channel notification orchestrator
│   │   └── smsService.js          # Twilio SMS delivery service
│   ├── test_remediation.js        # Automated Phase 1 security verification suite
│   ├── test_phase2.js             # Automated Phase 2 payment plan & room history suite
│   ├── test_phase3.js             # Automated Phase 3 expense & financial reporting suite
│   ├── test_phase4.js             # Automated Phase 4 email & SMS notification suite
│   ├── test_phase5.js             # Automated Phase 5 backup & recovery suite
│   ├── .env.example               # Backend environment template
│   ├── package.json               # Backend dependencies and scripts
│   └── server.js                  # Entry point, backup scheduler & admin seeding
├── Frontend/                      # React 19 SPA client (Vite + Tailwind v4)
│   ├── src/
│   │   ├── components/            # Reusable UI widgets, Modals & Navigation
│   │   │   ├── CreatePaymentPlanModal.jsx # Plan creation modal
│   │   │   ├── PaymentPlanScheduleModal.jsx # Installment payment schedule modal
│   │   │   ├── ResidentRoomHistoryModal.jsx # Resident room history modal
│   │   │   └── Sidebar.jsx        # Navigation sidebar with role filtering
│   │   ├── pages/                 # Application views
│   │   │   ├── Billing.jsx        # Invoices & payment plans
│   │   │   ├── Dashboard.jsx      # High-level KPIs & recent activity
│   │   │   ├── Expenses.jsx       # Operational expense tracker
│   │   │   ├── Login.jsx          # Login & registration forms
│   │   │   ├── Profile.jsx        # User profile
│   │   │   ├── Reports.jsx        # Financial analytics & occupancy
│   │   │   ├── Residents.jsx      # Resident directory & history view
│   │   │   └── Rooms.jsx          # Room directory & allocation
│   │   ├── services/              # Centralized Axios API client
│   │   ├── App.jsx                # Router definitions & protected routes
│   │   └── main.jsx               # React entry point
│   ├── .env.example               # Frontend environment template
│   ├── vite.config.js             # Vite configuration
│   └── package.json               # Frontend dependencies
├── docker-compose.yml             # Full-stack Docker orchestration
├── render.yaml                    # Render Blueprint cloud deployment
├── DEPLOYMENT.md                  # Comprehensive production deployment guide
├── package.json                   # Root monorepo scripts
└── README.md                      # Project documentation
```

---

## 🚀 Getting Started

### Prerequisites

Ensure you have the following installed:
- **Node.js** (v18.0.0 or higher) - [Download Node.js](https://nodejs.org/)
- **npm** (v9 or higher)
- **MongoDB** (Local instance running at `mongodb://127.0.0.1:27017` OR a free [MongoDB Atlas](https://cloud.mongodb.com) cluster)
- **Docker & Docker Compose** *(Optional, for containerized execution)*

---

### Option A: Quick Start (Recommended)

Run both Backend and Frontend seamlessly from the repository root:

1. **Clone the repository:**
   ```bash
   git clone https://github.com/ajaycladwin/Hostel-Management.git
   cd Hostel-Management
   ```

2. **Install all dependencies:**
   ```bash
   npm run install:all
   ```

3. **Configure Environment Files:**
   - In `Backend/`: copy `.env.example` to `.env`
   - In `Frontend/`: copy `.env.example` to `.env`
   *(See [Environment Configuration](#-environment-configuration) below)*

4. **Launch the servers:**
   - **Terminal 1** (Backend API):
     ```bash
     npm run server:dev
     ```
   - **Terminal 2** (Frontend Client):
     ```bash
     npm run client
     ```

5. **Access the application:**
   - Frontend Application: [http://localhost:5173](http://localhost:5173)
   - Backend API Health: [http://localhost:5000/api](http://localhost:5000/api)

---

### Option B: Manual Setup

#### 1. Backend Setup
```bash
cd Backend
cp .env.example .env
npm install
npm run dev
```
*Backend runs on [http://localhost:5000](http://localhost:5000).*

#### 2. Frontend Setup
```bash
cd Frontend
cp .env.example .env
npm install
npm run dev
```
*Frontend runs on [http://localhost:5173](http://localhost:5173).*

---

### Option C: Docker Compose Setup

Run MongoDB, Express Backend, and Nginx-powered React Frontend with one command:

```bash
# Start all containers in the background
docker compose up -d --build

# View container status
docker compose ps

# Follow container logs
docker compose logs -f
```

- **Frontend Client**: [http://localhost:3000](http://localhost:3000)
- **Backend REST API**: [http://localhost:5000/api](http://localhost:5000/api)
- **MongoDB Database**: Port `27017` (persistent storage via `mongo_data` volume)

---

## 🧪 Quality Assurance & Automated Testing

The project includes an end-to-end automated test suite covering all security, financial, notification, and backup requirements:

```bash
# Run all automated test suites from Backend
cd Backend
npm run test:all
```

### Test Suite Breakdown:
1. **Phase 1 Security Remediation** (`node test_remediation.js`):
   - 29/29 tests passing.
   - Public registration restriction, profile role protection, admin-only privileged account creation, resident billing access control, internal payment amount validation, idempotency, and ownership checks.
2. **Phase 2 Payment Plans & Room History** (`node test_phase2.js`):
   - 24/24 tests passing.
   - Installment plan creation, equal amount distribution, simulated installment recording, automated plan completion, and room change history logging.
3. **Phase 3 Expenses & Financial Reporting** (`node test_phase3.js`):
   - 14/14 tests passing.
   - Expense CRUD across all 8 categories, date range and category filtering, revenue vs. expense aggregation, and net profit/loss calculation.
4. **Phase 4 Multi-Channel Notifications** (`node test_phase4.js`):
   - 19 automated tests covering provider mocks, delivery failures, registration and room/bill/payment/maintenance triggers, admin history access, resident isolation, reminder idempotency, and SMS non-delivering test mode.
   - Provider delivery tests use mocked Nodemailer/Twilio transports; they do not verify real-world inbox or handset delivery.
5. **Phase 5 Data Backup & Recovery** (`node test_phase5.js`):
   - 14/14 tests passing.
   - Streaming BSON/JSON backup generation, Gzip compression, SHA-256 checksum verification, isolated database test restoration, and backup deletion.
6. **Frontend Production Build**:
   - `npm --prefix Frontend run build` successfully compiles with 0 errors via Vite.

---

## ⚙️ Environment Configuration

### Backend (`Backend/.env`)

| Variable | Required | Default / Example | Purpose |
|:---|:---:|:---|:---|
| `PORT` | Optional | `5000` | Port on which the Express server listens |
| `NODE_ENV` | Optional | `production` | Environment mode (`development` / `production`) |
| `MONGO_URI` | **Yes** | `mongodb://127.0.0.1:27017/hostelpro` | MongoDB local connection string or MongoDB Atlas URI |
| `JWT_SECRET` | **Yes** | `supersecretjwtkey123!` | Secure key (minimum 32 characters) for signing JWT tokens |
| `CLIENT_URL` | **Yes** | `http://localhost:5173` | Allowed frontend origin(s), comma-separated for multiple |
| `ADMIN_EMAIL` | Optional | `admin@hostelpro.com` | Email for initial auto-seeded admin account |
| `ADMIN_PASSWORD` | Optional | `123456` | Password for initial auto-seeded admin account |
| `SMTP_HOST` | Optional | `smtp.gmail.com` | SMTP host for email notifications |
| `SMTP_PORT` | Optional | `587` | SMTP port (587 for TLS, 465 for SSL) |
| `SMTP_SECURE` | Optional | `false` | Set to `true` for port 465 |
| `SMTP_USER` | Optional | `user@gmail.com` | SMTP username or service account email |
| `SMTP_PASS` | Optional | `your_app_password` | SMTP app password or API secret |
| `EMAIL_FROM` | Optional | `HostelPro <no-reply@hostel.com>` | Sender address for outgoing emails |
| `TWILIO_ACCOUNT_SID` | Optional | `ACxxxxxxxxxxxxxx` | Twilio Account SID for SMS dispatch |
| `TWILIO_AUTH_TOKEN` | Optional | `your_auth_token` | Twilio Auth Token |
| `TWILIO_PHONE_NUMBER`| Optional | `+1234567890` | Active Twilio phone number |
| `DEFAULT_COUNTRY_CODE` | Optional | `+91` | Country prefix for domestic 10-digit phone values |
| `SMS_MODE` | Optional | `test` | Set to `test` to disable external SMS delivery; no success is reported |
| `BILL_REMINDER_DAYS_BEFORE` | Optional | `3` | Upcoming due-date window for bill reminders |
| `NOTIFICATION_REMINDER_INTERVAL_MINUTES` | Optional | `60` | How often the backend scans for reminder-eligible bills |
| `BACKUP_DIR` | Optional | `Backend/backups` | Private backend directory for compressed backup archives; use the persistent disk mount path in hosted deployments |
| `BACKUP_RETENTION_DAYS`| Optional| `7` | Retention window in days before purging old archives |
| `BACKUP_SCHEDULE_ENABLED`| Optional| `false` | Enable automatic backups every 24 hours while the backend process is running |

### Frontend (`Frontend/.env`)

| Variable | Required | Default / Example | Purpose |
|:---|:---:|:---|:---|
| `VITE_API_URL` | **Yes** | `http://localhost:5000/api` | Base URL of the backend REST API |

---

## 🔑 Default Login Credentials

When the backend starts up for the first time with an empty database, it automatically provisions a default administrator user:

- **Email**: `admin@hostelpro.com` *(or `ajay@gmail.com`)*
- **Password**: `123456` *(or the value configured in `ADMIN_PASSWORD`)*
- **Role**: `admin`

Log in via the `/login` route to access the Admin Dashboard, configure rooms, manage residents, create payment plans, track expenses, and execute backups.

---

## 📡 REST API Endpoints Reference

All endpoints except `/api/auth/register` and `/api/auth/login` require an `Authorization: Bearer <token>` header with a valid JWT.

### Authentication & Users (`/api/auth`, `/api/users`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a new user (**strictly enforced as `resident`**) |
| `POST` | `/api/auth/login` | Public | Authenticate user & receive JWT token |
| `GET` | `/api/auth/profile` | Authenticated | Retrieve current user profile |
| `PUT` | `/api/auth/profile` | Authenticated | Update user profile (**role modification strictly blocked**) |
| `POST` | `/api/users` | Admin | Create privileged user (`admin` or `staff`) |
| `GET` | `/api/users` | Admin | List all user accounts |

### Rooms & Allocations (`/api/rooms`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/rooms` | Admin, Staff | Retrieve all rooms |
| `GET` | `/api/rooms/available` | Admin, Staff | List rooms with vacant capacity |
| `POST` | `/api/rooms` | Admin, Staff | Create a new room |
| `PUT` | `/api/rooms/:id` | Admin, Staff | Update room details |
| `DELETE` | `/api/rooms/:id` | Admin, Staff | Delete room |
| `POST` | `/api/rooms/allocate` | Admin, Staff | Allocate resident to room & log history |
| `POST` | `/api/rooms/checkout` | Admin, Staff | Checkout resident, release bed & log history |
| `GET` | `/api/rooms/:id/history` | Admin, Staff | Retrieve audit history for a specific room |

### Residents (`/api/residents`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/residents` | Admin, Staff | List all residents |
| `GET` | `/api/residents/:id` | Admin, Staff, Resident | Get resident profile details |
| `POST` | `/api/residents` | Admin, Staff | Register a new resident profile |
| `PUT` | `/api/residents/:id` | Admin, Staff | Update resident profile |
| `DELETE` | `/api/residents/:id` | Admin, Staff | Delete resident record |
| `GET` | `/api/residents/:id/room-history`| Admin, Staff, Resident | Get room change history for a resident |

### Maintenance Requests (`/api/maintenance`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/maintenance` | Admin, Staff, Resident | List maintenance tickets (residents view own) |
| `GET` | `/api/maintenance/:id` | Admin, Staff, Resident | Get maintenance ticket by ID |
| `POST` | `/api/maintenance` | Admin, Staff, Resident | Submit new maintenance request |
| `PUT` | `/api/maintenance/:id` | Admin, Staff, Resident | Update maintenance ticket details |
| `PATCH`| `/api/maintenance/:id/status` | Admin, Staff | Update ticket status & dispatch notifications |
| `DELETE`| `/api/maintenance/:id` | Admin, Staff | Delete maintenance record |

### Bills & Payments (`/api/bills`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/bills` | Admin, Staff, Resident | List invoices (residents view only own bills) |
| `GET` | `/api/bills/payments/history` | Admin, Staff, Resident | Read payment history (residents see only their own) |
| `GET` | `/api/bills/:id` | Admin, Staff, Resident | Get invoice details |
| `GET` | `/api/bills/resident/:residentId` | Admin, Staff, Resident | Get bills for specific resident |
| `POST` | `/api/bills` | Admin, Staff | Create invoice (**Resident forbidden**) |
| `PUT` | `/api/bills/:id` | Admin, Staff | Update invoice (**Resident forbidden**) |
| `PATCH`| `/api/bills/:id/pay` | Admin, Staff | Record authorized administrative offline payment (**Resident forbidden**) |
| `POST` | `/api/bills/:id/payments` | Resident (own bill) | Record an internal simulated partial or full payment |
| `DELETE`| `/api/bills/:id` | Admin, Staff | Delete invoice (**Resident forbidden**) |

### Payment Plans (`/api/payment-plans`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/payment-plans` | Admin, Staff, Resident | List payment plans (residents view own) |
| `GET` | `/api/payment-plans/:id` | Admin, Staff, Resident | Get payment plan details |
| `GET` | `/api/payment-plans/bill/:billId` | Admin, Staff, Resident | Get payment plan for a specific bill |
| `POST` | `/api/payment-plans` | Admin, Staff | Create installment plan for an unpaid bill |
| `POST` | `/api/payment-plans/:id/installments/:installmentNumber/pay` | Resident (own plan) | Record an eligible installment in the academic simulation |


### Expense Tracking (`/api/expenses`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/expenses` | Admin, Staff | List expenses with category/date filtering |
| `GET` | `/api/expenses/:id` | Admin, Staff | Get expense details by ID |
| `POST` | `/api/expenses` | Admin, Staff | Record a new operational expense |
| `PUT` | `/api/expenses/:id` | Admin, Staff | Update expense record |
| `DELETE`| `/api/expenses/:id` | Admin, Staff | Delete expense record |
| `GET` | `/api/expenses/summary/categories` | Admin, Staff | Category-wise expense aggregations |

### Reports & Financial Analytics (`/api/reports`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/reports/dashboard` | Admin, Staff, Resident | High-level metrics, counts & recent activity |
| `GET` | `/api/reports/occupancy` | Admin, Staff | Room & bed capacity statistics |
| `GET` | `/api/reports/revenue` | Admin | Monthly revenue, expenses & Net Profit/Loss |
| `GET` | `/api/reports/maintenance` | Admin, Staff | Maintenance resolution metrics |

### Notifications (`/api/notifications`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/notifications` | Authenticated | Get notifications for authenticated user |
| `PATCH`| `/api/notifications/:id/read` | Authenticated | Mark a notification as read |
| `PATCH`| `/api/notifications/read-all` | Authenticated | Mark all notifications as read |
| `GET` | `/api/notifications/admin/history` | Admin | View paged email/SMS history with masked recipient details and delivery status |

Notification triggers are attached to registration, room allocation, bill generation, payment recording, and maintenance status changes. Email uses SMTP settings in the backend environment. SMS uses Twilio only when valid credentials are configured and `SMS_MODE` is not `test`; otherwise configure `SMS_MODE=test` to explicitly disable sending. The due-reminder worker checks bills within `BILL_REMINDER_DAYS_BEFORE` and uses stable database event keys to avoid duplicate messages after restarts. Configure the same SMTP/Twilio and reminder variables in the deployed backend environment; credentials must never be added to frontend variables.

### Database Backup & Recovery (`/api/backups`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/backups` | Admin | List all backup archives and execution logs |
| `POST` | `/api/backups` | Admin | Trigger an immediate full database backup |
| `POST` | `/api/backups/:backupId/restore` | Admin | Replace active database after `confirmOverwrite: true`; creates a safety backup first |
| `POST` | `/api/backups/:backupId/restore-test` | Admin | Restore into an isolated `hostelpro_verify_` database |
| `GET` | `/api/backups/:backupId/verify` | Admin | Validate checksum, manifest, BSON documents and indexes |
| `GET` | `/api/backups/:backupId/download` | Admin | Download archive through authenticated API |
| `DELETE`| `/api/backups/:backupId` | Admin | Permanently delete archive and metadata |

---

## 🌐 Production Deployment

Comprehensive deployment guidelines for cloud platforms and containers are documented in **[DEPLOYMENT.md](./DEPLOYMENT.md)**.

### Deployment Summary
- **Backend API**: Deploy on [Render](https://render.com) using the Node web service configuration or the provided [`render.yaml`](./render.yaml).
- **Frontend Client**: Deploy on [Vercel](https://vercel.com) or [Netlify](https://netlify.com) with standard Vite presets.
- **Database**: Free managed [MongoDB Atlas](https://cloud.mongodb.com) cluster with network access allowed (`0.0.0.0/0`).
- **Self-Hosted VPS**: Use `docker compose up -d --build` on any Linux/Unix server with Docker and Docker Compose installed.

👉 For detailed, step-by-step instructions, see **[DEPLOYMENT.md](./DEPLOYMENT.md)**.

---

## 📄 License

This project is licensed under the [ISC License](./Backend/package.json). Feel free to use and customize for educational or organizational purposes.

### Academic payment simulation

Payments are internal academic records only; the application does not transfer real money or connect to a bank. UPI, Card, and Net Banking are method labels for simulation. The app never requests card numbers, CVVs, UPI PINs, bank account numbers, or banking passwords. Residents may pay up to the outstanding balance; each recorded payment has its own transaction reference and receipt.
