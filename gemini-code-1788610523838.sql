-- 1. Users Table (Authentication & Permissions)
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT CHECK(role IN ('student', 'faculty', 'super_admin')) NOT NULL DEFAULT 'student',
    is_verified INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Project Pool (Pre-Seeded 100 Topics)
CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    domain TEXT NOT NULL,
    description TEXT,
    is_claimed INTEGER NOT NULL DEFAULT 0,
    claimed_by_student_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    assigned_faculty_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    claimed_at DATETIME
);

-- 3. Milestone Submissions
CREATE TABLE submissions (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id),
    week_number INTEGER NOT NULL CHECK(week_number BETWEEN 1 AND 16),
    markdown_path TEXT NOT NULL,
    submission_status TEXT CHECK(submission_status IN ('submitted', 'resubmission_requested', 'approved')) DEFAULT 'submitted',
    
    -- Faculty Gates
    faculty_gate_cleared INTEGER NOT NULL DEFAULT 0,
    faculty_remarks TEXT,
    faculty_remarks_updated_at DATETIME,
    
    -- Mistral AI Technical Audit (Strictly Protected Internal Columns)
    ai_audit_status TEXT CHECK(ai_audit_status IN ('pending', 'processing', 'completed', 'failed')) DEFAULT 'pending',
    ai_retry_count INTEGER DEFAULT 0,
    ai_progress_score REAL,
    ai_summary TEXT,
    ai_missing_tasks TEXT,       -- JSON Array string
    ai_faculty_action_needed INTEGER DEFAULT 0,
    ai_raw_json TEXT,            -- Immutable Full JSON Audit
    
    submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(student_id, week_number)
);

-- 4. Project Switch Requests
CREATE TABLE project_switch_requests (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    current_project_id TEXT NOT NULL REFERENCES projects(id),
    target_project_id TEXT NOT NULL REFERENCES projects(id),
    reason TEXT NOT NULL,
    status TEXT CHECK(status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
    admin_notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME
);

-- 5. Immutable System Audit Trail (Event Sourcing)
CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL REFERENCES users(id),
    target_student_id TEXT REFERENCES users(id),
    action_type TEXT NOT NULL,
    payload_diff TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_sub_student ON submissions(student_id);
CREATE INDEX idx_sub_week ON submissions(week_number);
CREATE INDEX idx_sub_audit_status ON submissions(ai_audit_status);
CREATE INDEX idx_proj_claimed ON projects(is_claimed);