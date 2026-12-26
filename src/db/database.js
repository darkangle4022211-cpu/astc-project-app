/**
 * Database Layer — sql.js (pure JS/WASM SQLite, no native compilation)
 * Provides a wrapper that mimics the better-sqlite3 API for compatibility
 */
const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

// Ensure data directory exists
const dataDir = path.resolve(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.resolve(process.env.DB_PATH || path.join(dataDir, 'fyp.db'));
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

let wrapper = null;
let SQL = null;
let initPromise = null;

/**
 * Wrapper around sql.js Database that provides a better-sqlite3-compatible API
 */
class DatabaseWrapper {
  constructor(sqlDb) {
    this._db = sqlDb;
    this._inTransaction = false;
  }

  /**
   * Execute raw SQL (multiple statements, no return)
   */
  exec(sql) {
    this._db.run(sql);
  }

  /**
   * Prepare a statement and return a statement-like object
   */
  prepare(sql) {
    return new StatementWrapper(this._db, sql);
  }

  /**
   * Create a transaction function
   */
  transaction(fn) {
    return (...args) => {
      this._inTransaction = true;
      this._db.run('BEGIN TRANSACTION');
      try {
        const result = fn(...args);
        this._db.run('COMMIT');
        this._inTransaction = false;
        this._save();
        return result;
      } catch (err) {
        try { this._db.run('ROLLBACK'); } catch (e) { /* ignore */ }
        this._inTransaction = false;
        throw err;
      }
    };
  }

  /**
   * Set pragma
   */
  pragma(statement) {
    this._db.run(`PRAGMA ${statement}`);
  }

  /**
   * Save database to disk
   */
  _save() {
    try {
      const data = this._db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(dbPath, buffer);
    } catch (err) {
      console.error('[DB] Save error:', err.message);
    }
  }

  /**
   * Close the database
   */
  close() {
    this._save();
    this._db.close();
    console.log('[DB] Connection closed');
  }
}

/**
 * Statement wrapper that mimics better-sqlite3's prepared statement API
 */
class StatementWrapper {
  constructor(db, sql) {
    this._db = db;
    this._sql = sql;
  }

  /**
   * Run a statement (INSERT, UPDATE, DELETE) — returns { changes, lastInsertRowid }
   */
  run(...params) {
    this._db.run(this._sql, params);
    // Get changes count
    const changesResult = this._db.exec('SELECT changes() as c');
    const changes = changesResult.length > 0 && changesResult[0].values.length > 0
      ? changesResult[0].values[0][0] : 0;
    // Save after writes (only if not inside a transaction)
    if (wrapper && !wrapper._inTransaction) wrapper._save();
    return { changes };
  }

  /**
   * Get a single row — returns object or undefined
   */
  get(...params) {
    try {
      const stmt = this._db.prepare(this._sql);
      stmt.bind(params);
      if (stmt.step()) {
        const row = stmt.getAsObject();
        stmt.free();
        return row;
      }
      stmt.free();
      return undefined;
    } catch (err) {
      // If the statement has issues, return undefined
      console.error('[DB] Get error:', err.message, 'SQL:', this._sql.substring(0, 100));
      return undefined;
    }
  }

  /**
   * Get all matching rows — returns array of objects
   */
  all(...params) {
    try {
      const stmt = this._db.prepare(this._sql);
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.free();
      return rows;
    } catch (err) {
      console.error('[DB] All error:', err.message, 'SQL:', this._sql.substring(0, 100));
      return [];
    }
  }
}

/**
 * Initialize the SQL.js WASM module (called once)
 */
async function initDb() {
  if (!initPromise) {
    initPromise = (async () => {
      SQL = await initSqlJs();

      let db;
      // Load existing database or create new
      if (fs.existsSync(dbPath)) {
        const fileBuffer = fs.readFileSync(dbPath);
        db = new SQL.Database(fileBuffer);
        console.log('[DB] Loaded existing database from', dbPath);
      } else {
        db = new SQL.Database();
        console.log('[DB] Created new database');
      }

      wrapper = new DatabaseWrapper(db);
      wrapper.pragma('journal_mode = WAL');
      wrapper.pragma('foreign_keys = ON');

      initializeSchema();
      await seedDefaultAdmin();
      wrapper._save();

      return wrapper;
    })();
  }
  return initPromise;
}

/**
 * Get the database wrapper (synchronous, must call initDb first)
 */
function getDb() {
  if (!wrapper) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return wrapper;
}

function initializeSchema() {
  wrapper.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT CHECK(role IN ('student', 'faculty', 'super_admin')) NOT NULL DEFAULT 'student',
      is_verified INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      domain TEXT NOT NULL,
      description TEXT,
      is_claimed INTEGER NOT NULL DEFAULT 0,
      claimed_by_student_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      assigned_faculty_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      claimed_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS milestone_roadmaps (
      id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      week_number INTEGER NOT NULL CHECK(week_number BETWEEN 1 AND 16),
      expected_tasks TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(project_id, week_number)
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id),
      week_number INTEGER NOT NULL CHECK(week_number BETWEEN 1 AND 16),
      markdown_content TEXT,
      markdown_path TEXT,
      submission_status TEXT CHECK(submission_status IN ('submitted', 'resubmission_requested', 'approved')) DEFAULT 'submitted',
      faculty_gate_cleared INTEGER NOT NULL DEFAULT 0,
      faculty_remarks TEXT,
      faculty_remarks_updated_at DATETIME,
      ai_audit_status TEXT CHECK(ai_audit_status IN ('pending', 'processing', 'completed', 'failed')) DEFAULT 'pending',
      ai_retry_count INTEGER DEFAULT 0,
      ai_progress_score REAL,
      ai_summary TEXT,
      ai_missing_tasks TEXT,
      ai_faculty_action_needed INTEGER DEFAULT 0,
      ai_technical_critique TEXT,
      ai_raw_json TEXT,
      submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(student_id, week_number)
    );

    CREATE TABLE IF NOT EXISTS project_switch_requests (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      current_project_id TEXT REFERENCES projects(id),
      target_project_id TEXT NOT NULL REFERENCES projects(id),
      reason TEXT NOT NULL,
      status TEXT CHECK(status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
      admin_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      target_student_id TEXT REFERENCES users(id),
      action_type TEXT NOT NULL,
      payload_diff TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_id TEXT NOT NULL REFERENCES users(id),
      type TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT,
      sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      is_read INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Create indexes (sql.js doesn't error on IF NOT EXISTS for indexes in all cases,
  // so we wrap each in a try-catch)
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_sub_student ON submissions(student_id)',
    'CREATE INDEX IF NOT EXISTS idx_sub_week ON submissions(week_number)',
    'CREATE INDEX IF NOT EXISTS idx_sub_audit_status ON submissions(ai_audit_status)',
    'CREATE INDEX IF NOT EXISTS idx_proj_claimed ON projects(is_claimed)',
    'CREATE INDEX IF NOT EXISTS idx_proj_faculty ON projects(assigned_faculty_id)',
    'CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)',
    'CREATE INDEX IF NOT EXISTS idx_users_verified ON users(is_verified)',
    'CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id)',
    'CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id)',
    'CREATE INDEX IF NOT EXISTS idx_milestone_project ON milestone_roadmaps(project_id)',
  ];

  for (const idx of indexes) {
    try { wrapper.exec(idx); } catch (e) { /* index may already exist */ }
  }

  // Default system config
  try {
    wrapper.exec("INSERT OR IGNORE INTO system_config (key, value) VALUES ('semester_archived', 'false')");
    wrapper.exec("INSERT OR IGNORE INTO system_config (key, value) VALUES ('current_semester', '2026-Fall')");
  } catch (e) { /* already exists */ }

  // Migration: Ensure current_project_id in project_switch_requests allows NULL (for custom proposals)
  try {
    const psrCols = wrapper.prepare('PRAGMA table_info(project_switch_requests)').all();
    const curProjCol = psrCols.find(c => c.name === 'current_project_id');
    if (curProjCol && curProjCol.notnull === 1) {
      console.log('[DB] Migrating project_switch_requests to allow NULL current_project_id...');
      wrapper.exec(`
        CREATE TABLE project_switch_requests_migrated (
          id TEXT PRIMARY KEY,
          student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          current_project_id TEXT REFERENCES projects(id),
          target_project_id TEXT NOT NULL REFERENCES projects(id),
          reason TEXT NOT NULL,
          status TEXT CHECK(status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
          admin_notes TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          resolved_at DATETIME
        );
        INSERT INTO project_switch_requests_migrated SELECT * FROM project_switch_requests;
        DROP TABLE project_switch_requests;
        ALTER TABLE project_switch_requests_migrated RENAME TO project_switch_requests;
      `);
      wrapper._save();
      console.log('[DB] project_switch_requests migration complete and saved to disk');
    }
  } catch (e) {
    console.error('[DB] Migration error:', e.message);
  }

  console.log('[DB] Schema initialized successfully');
}

async function seedDefaultAdmin() {
  const existing = wrapper.prepare('SELECT id FROM users WHERE role = ?').get('super_admin');
  if (!existing) {
    const bcrypt = require('bcryptjs');
    const { v4: uuidv4 } = require('uuid');
    const hash = bcrypt.hashSync('admin123', 12);
    wrapper.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role, is_verified)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), 'admin@fyp.local', hash, 'System Administrator', 'super_admin', 1);
    console.log('[DB] Default admin created: admin@fyp.local / admin123');
  }
}

function closeDb() {
  if (wrapper) {
    wrapper.close();
    wrapper = null;
    initPromise = null;
    console.log('[DB] Connection closed');
  }
}

module.exports = { initDb, getDb, closeDb };
