# ASTC Project App (Autonomous FYP Milestone & Audit Governance Platform) — Architecture & Knowledge Graph Report

- **Generated:** 2026-09-24T18:29:42Z
- **Version:** `1.0.0`
- **Architecture Pattern:** Full-Stack Node.js/Express MVC Platform with WASM SQLite, Mistral AI & Puppeteer
- **Total Nodes:** 8
- **Total Edges:** 9
- **Subsystem Groups:** 5

---

## 1. Executive Summary
Autonomous student Final Year Project (FYP) milestone management and audit platform featuring Express.js, sql.js WASM SQLite engine, Mistral AI automated review synthesis, and Puppeteer PDF audit dossier generation.

---

## 2. Subsystems & Component Communities

### 📦 Subsystem: Express Application Server
*HTTP engine, Helmet security, rate limiters, and session storage.*

- **`src/server.js`** (`entrypoint`): Main entrypoint: initializes WASM SQLite, mounts Helmet and session middleware. *(Path: `src/server.js`)*
- **`admin/dashboard.html`** (`view`): Admin command center with milestone approval tables and KPI metrics. *(Path: `public/admin/dashboard.html`)*
- **`student/dashboard.html`** (`view`): Student submission dashboard tracking milestone statuses and AI comments. *(Path: `public/student/dashboard.html`)*

### 📦 Subsystem: Governance Controllers
*Auth, Admin milestone audits, and Student project proposals.*

- **`authController.js`** (`controller`): Handles login, registration, password hashing (bcryptjs), and cookie auth. *(Path: `src/controllers/authController.js`)*
- **`adminController.js`** (`controller`): Admin governance: milestone scheduling, supervisor allocation, audit reviews. *(Path: `src/controllers/adminController.js`)*

### 📦 Subsystem: Mistral AI Audit Engine
*Automated rubric critique, novelty scoring, and feedback synthesis.*

- **`@mistralai/mistralai`** (`ai_auditor`): Mistral client analyzing student proposal documents against academic standards. *(Path: `src/services/aiAudit.js`)*

### 📦 Subsystem: Puppeteer PDF Dossier Generator
*Headless browser PDF rendering for official audit certificates.*

- **`Puppeteer Dossier Engine`** (`pdf_engine`): Headless Chromium instance converting HTML audit dossiers into signed PDFs. *(Path: `src/services/pdfService.js`)*

### 📦 Subsystem: sql.js WASM Persistence
*SQLite in WebAssembly with memory-to-disk synchronous writing.*

- **`data/fyp.db`** (`database`): WASM SQLite database storing users, projects, deliverables, and scores. *(Path: `data/fyp.db`)*

---

## 3. Communication Protocols & Edge Relationships

- **`server_entry`** ➜ **`wasm_sqlite`**: initDb() *(Protocol: `sql.js WASM`)*
- **`server_entry`** ➜ **`auth_controller`**: POST /api/auth/* *(Protocol: `Express Router`)*
- **`server_entry`** ➜ **`admin_controller`**: POST /api/admin/* *(Protocol: `Express Router`)*
- **`admin_controller`** ➜ **`mistral_ai`**: CritiqueProposal() *(Protocol: `Mistral REST API`)*
- **`admin_controller`** ➜ **`puppeteer_pdf`**: RenderAuditDossier() *(Protocol: `CDP Protocol`)*
- **`auth_controller`** ➜ **`wasm_sqlite`**: SELECT * FROM users *(Protocol: `SQL Query`)*
- **`admin_controller`** ➜ **`wasm_sqlite`**: UPDATE milestones *(Protocol: `SQL Query`)*
- **`admin_ui`** ➜ **`server_entry`**: GET /api/admin/projects *(Protocol: `Fetch API`)*
- **`student_ui`** ➜ **`server_entry`**: POST /api/student/submit *(Protocol: `Multipart FormData`)*

---

## 4. End-to-End Data & Lifecycle Flows

### 🔄 Milestone Deliverable Audit & Verification
- 1. Student team submits milestone report and code repository URL
- 2. Server saves submission record in WASM SQLite and notifies supervisor
- 3. Admin triggers AI audit; Mistral AI evaluates scope, objectives, and code clarity
- 4. AI suggestions and rubric score preview presented on admin review dashboard
- 5. Committee signs off milestone; Puppeteer compiles comprehensive PDF audit dossier
