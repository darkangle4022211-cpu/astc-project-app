/**
 * Admin Controller — Streamlined for Project Management, 16-Week Plans, CSV Import & Student Overview
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const { getDb } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// All admin routes require super_admin role
router.use(requireAuth, requireRole('super_admin'));

// ─── DASHBOARD STATS ────────────────────────────────────

// GET /api/admin/stats — Basic stats for admin header
router.get('/stats', (req, res) => {
  try {
    const db = getDb();
    const totalProjects = db.prepare('SELECT COUNT(*) as count FROM projects').get().count;
    const claimedProjects = db.prepare('SELECT COUNT(*) as count FROM projects WHERE is_claimed = 1').get().count;
    const availableProjects = totalProjects - claimedProjects;
    const totalStudents = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'student'").get().count;
    const pendingSwitchRequests = db.prepare("SELECT COUNT(*) as count FROM project_switch_requests WHERE status = 'pending'").get().count;

    res.json({
      totalProjects,
      availableProjects,
      claimedProjects,
      totalStudents,
      pendingSwitchRequests
    });
  } catch (err) {
    console.error('[ADMIN] Stats error:', err);
    res.status(500).json({ error: 'Failed to load stats' });
  }
});

// ─── PROJECT MANAGEMENT ─────────────────────────────────

// GET /api/admin/projects — List all projects with student assignment & roadmap count
router.get('/projects', (req, res) => {
  try {
    const db = getDb();
    const { domain, status, search } = req.query;

    let query = `
      SELECT p.id, p.title, p.domain, p.description, p.is_claimed, p.claimed_at,
             p.claimed_by_student_id,
             s.full_name as student_name, s.email as student_email,
             (SELECT COUNT(*) FROM milestone_roadmaps mr WHERE mr.project_id = p.id) as milestone_count
      FROM projects p
      LEFT JOIN users s ON p.claimed_by_student_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (domain) {
      query += ' AND p.domain = ?';
      params.push(domain);
    }
    if (status === 'available') {
      query += ' AND p.is_claimed = 0';
    } else if (status === 'claimed') {
      query += ' AND p.is_claimed = 1';
    }
    if (search) {
      query += ' AND (p.title LIKE ? OR p.domain LIKE ? OR p.description LIKE ? OR s.full_name LIKE ? OR s.email LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY p.is_claimed ASC, p.domain ASC, p.title ASC';
    const projects = db.prepare(query).all(...params);

    // Get unique domains for filter dropdown
    const domains = db.prepare('SELECT DISTINCT domain FROM projects WHERE domain IS NOT NULL ORDER BY domain').all();

    res.json({
      projects,
      domains: domains.map(d => d.domain)
    });
  } catch (err) {
    console.error('[ADMIN] Projects error:', err);
    res.status(500).json({ error: 'Failed to load projects' });
  }
});

// GET /api/admin/projects/:id — Get full project details including 16-week milestone plan
router.get('/projects/:id', (req, res) => {
  try {
    const db = getDb();
    const project = db.prepare(`
      SELECT p.*, s.full_name as student_name, s.email as student_email
      FROM projects p
      LEFT JOIN users s ON p.claimed_by_student_id = s.id
      WHERE p.id = ?
    `).get(req.params.id);

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    // Get milestones (Weeks 1 to 16)
    const milestones = db.prepare(`
      SELECT week_number, expected_tasks
      FROM milestone_roadmaps
      WHERE project_id = ?
      ORDER BY week_number ASC
    `).all(project.id);

    res.json({
      ...project,
      milestones
    });
  } catch (err) {
    console.error('[ADMIN] Get project error:', err);
    res.status(500).json({ error: 'Failed to load project details' });
  }
});

// POST /api/admin/projects — Create a project with its 16-week milestone plan
router.post('/projects', (req, res) => {
  try {
    const db = getDb();
    const { title, domain, description, milestones } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Project title is required' });
    }

    const projectId = uuidv4();
    const finalDomain = domain && domain.trim() ? domain.trim() : 'General';
    const finalDesc = description && description.trim() ? description.trim() : '';

    const createTransaction = db.transaction(() => {
      // 1. Insert Project
      db.prepare(`
        INSERT INTO projects (id, title, domain, description, is_claimed)
        VALUES (?, ?, ?, ?, 0)
      `).run(projectId, title.trim(), finalDomain, finalDesc);

      // 2. Insert Milestones (1 to 16)
      if (Array.isArray(milestones) && milestones.length > 0) {
        const milestoneStmt = db.prepare(`
          INSERT INTO milestone_roadmaps (id, project_id, week_number, expected_tasks)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(project_id, week_number)
          DO UPDATE SET expected_tasks = excluded.expected_tasks, updated_at = CURRENT_TIMESTAMP
        `);

        for (const m of milestones) {
          const weekNum = parseInt(m.weekNumber || m.week_number);
          const tasks = (m.expectedTasks || m.expected_tasks || m.tasks || '').trim();
          if (weekNum >= 1 && weekNum <= 16 && tasks) {
            milestoneStmt.run(uuidv4(), projectId, weekNum, tasks);
          }
        }
      }
    });

    createTransaction();

    res.status(201).json({
      message: 'Project created successfully',
      projectId
    });
  } catch (err) {
    console.error('[ADMIN] Create project error:', err);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

// PUT /api/admin/projects/:id — Update a project and its 16-week plan
router.put('/projects/:id', (req, res) => {
  try {
    const db = getDb();
    const projectId = req.params.id;
    const { title, domain, description, milestones } = req.body;

    const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
    if (!existing) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const updateTransaction = db.transaction(() => {
      db.prepare(`
        UPDATE projects
        SET title = COALESCE(?, title),
            domain = COALESCE(?, domain),
            description = COALESCE(?, description)
        WHERE id = ?
      `).run(title ? title.trim() : null, domain ? domain.trim() : null, description ? description.trim() : null, projectId);

      if (Array.isArray(milestones)) {
        const milestoneStmt = db.prepare(`
          INSERT INTO milestone_roadmaps (id, project_id, week_number, expected_tasks)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(project_id, week_number)
          DO UPDATE SET expected_tasks = excluded.expected_tasks, updated_at = CURRENT_TIMESTAMP
        `);

        for (const m of milestones) {
          const weekNum = parseInt(m.weekNumber || m.week_number);
          const tasks = (m.expectedTasks || m.expected_tasks || m.tasks || '').trim();
          if (weekNum >= 1 && weekNum <= 16 && tasks) {
            milestoneStmt.run(uuidv4(), projectId, weekNum, tasks);
          }
        }
      }
    });

    updateTransaction();

    res.json({ message: 'Project updated successfully' });
  } catch (err) {
    console.error('[ADMIN] Update project error:', err);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

// DELETE /api/admin/projects/:id — Delete a project
router.delete('/projects/:id', (req, res) => {
  try {
    const db = getDb();
    const projectId = req.params.id;

    const deleteTransaction = db.transaction(() => {
      db.prepare('DELETE FROM submissions WHERE project_id = ?').run(projectId);
      db.prepare('DELETE FROM project_switch_requests WHERE current_project_id = ? OR target_project_id = ?').run(projectId, projectId);
      db.prepare('DELETE FROM milestone_roadmaps WHERE project_id = ?').run(projectId);
      db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
    });

    deleteTransaction();

    res.json({ message: 'Project deleted successfully' });
  } catch (err) {
    console.error('[ADMIN] Delete project error:', err);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

// POST /api/admin/projects/:id/unassign — Release/unassign a claimed project
router.post('/projects/:id/unassign', (req, res) => {
  try {
    const db = getDb();
    const projectId = req.params.id;

    db.prepare(`
      UPDATE projects
      SET is_claimed = 0, claimed_by_student_id = NULL, claimed_at = NULL
      WHERE id = ?
    `).run(projectId);

    res.json({ message: 'Project unassigned and made available for students' });
  } catch (err) {
    console.error('[ADMIN] Unassign project error:', err);
    res.status(500).json({ error: 'Failed to unassign project' });
  }
});

// POST /api/admin/projects/import — CSV import of projects with 16-week milestone plans
router.post('/projects/import', (req, res) => {
  try {
    const db = getDb();
    const { projects } = req.body;

    if (!Array.isArray(projects) || projects.length === 0) {
      return res.status(400).json({ error: 'Provide an array of projects to import' });
    }

    const insertProjectStmt = db.prepare(`
      INSERT INTO projects (id, title, domain, description, is_claimed)
      VALUES (?, ?, ?, ?, 0)
    `);

    const insertMilestoneStmt = db.prepare(`
      INSERT INTO milestone_roadmaps (id, project_id, week_number, expected_tasks)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, week_number)
      DO UPDATE SET expected_tasks = excluded.expected_tasks, updated_at = CURRENT_TIMESTAMP
    `);

    const importTransaction = db.transaction((items) => {
      let count = 0;
      for (const item of items) {
        const title = item.title ? item.title.trim() : '';
        if (!title) continue;

        const domain = item.domain && item.domain.trim() ? item.domain.trim() : 'General';
        const description = item.description && item.description.trim() ? item.description.trim() : '';
        const projectId = uuidv4();

        insertProjectStmt.run(projectId, title, domain, description);
        count++;

        // Import up to 16 weeks of milestone plan
        // Item can have 'weeks' array or 'milestones' array or properties week1..week16
        const weekData = item.weeks || item.milestones || {};
        for (let w = 1; w <= 16; w++) {
          let tasks = '';
          if (Array.isArray(weekData)) {
            const found = weekData.find(m => (m.weekNumber || m.week_number) === w);
            tasks = found ? (found.expectedTasks || found.expected_tasks || found.tasks || '') : '';
          } else if (typeof weekData === 'object' && weekData !== null) {
            tasks = weekData[`week${w}`] || weekData[`Week ${w}`] || weekData[`week_${w}`] || weekData[`w${w}`] || weekData[w] || '';
          }
          if (!tasks && item[`week${w}`]) {
            tasks = item[`week${w}`];
          }
          if (!tasks && item[`Week ${w}`]) {
            tasks = item[`Week ${w}`];
          }

          if (tasks && typeof tasks === 'string' && tasks.trim()) {
            insertMilestoneStmt.run(uuidv4(), projectId, w, tasks.trim());
          }
        }
      }
      return count;
    });

    const importedCount = importTransaction(projects);
    res.status(201).json({
      message: `Successfully imported ${importedCount} project(s) with their 16-week milestone plans.`,
      count: importedCount
    });
  } catch (err) {
    console.error('[ADMIN] Import error:', err);
    res.status(500).json({ error: 'Failed to import projects' });
  }
});

// ─── MILESTONE ROADMAPS ─────────────────────────────────

// GET /api/admin/milestones/:projectId — Get milestones for a project
router.get('/milestones/:projectId', (req, res) => {
  try {
    const db = getDb();
    const milestones = db.prepare(`
      SELECT * FROM milestone_roadmaps
      WHERE project_id = ?
      ORDER BY week_number ASC
    `).all(req.params.projectId);

    res.json({ milestones });
  } catch (err) {
    console.error('[ADMIN] Milestones error:', err);
    res.status(500).json({ error: 'Failed to load milestones' });
  }
});

// POST /api/admin/milestones/:projectId/batch — Batch save all milestone weeks at once
router.post('/milestones/:projectId/batch', (req, res) => {
  try {
    const db = getDb();
    const { milestones } = req.body;
    if (!Array.isArray(milestones) || milestones.length === 0) {
      return res.status(400).json({ error: 'Provide an array of milestones' });
    }

    const upsertStmt = db.prepare(`
      INSERT INTO milestone_roadmaps (id, project_id, week_number, expected_tasks)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, week_number)
      DO UPDATE SET expected_tasks = ?, updated_at = CURRENT_TIMESTAMP
    `);

    const saveBatch = db.transaction((items) => {
      let count = 0;
      for (const m of items) {
        if (!m.weekNumber || !m.expectedTasks) continue;
        const tasks = m.expectedTasks.trim();
        if (!tasks) continue;
        upsertStmt.run(uuidv4(), req.params.projectId, m.weekNumber, tasks, tasks);
        count++;
      }
      return count;
    });

    const savedCount = saveBatch(milestones);
    res.json({ message: `Successfully saved ${savedCount} milestone weeks.` });
  } catch (err) {
    console.error('[ADMIN] Batch milestone error:', err);
    res.status(500).json({ error: 'Failed to save milestones' });
  }
});

// ─── STUDENT MANAGEMENT ─────────────────────────────────

// GET /api/admin/students — List registered students and their assigned projects
router.get('/students', (req, res) => {
  try {
    const db = getDb();
    const { search } = req.query;

    let query = `
      SELECT u.id, u.full_name, u.email, u.is_verified, u.created_at,
             p.id as project_id, p.title as project_title, p.domain as project_domain, p.claimed_at
      FROM users u
      LEFT JOIN projects p ON p.claimed_by_student_id = u.id
      WHERE u.role = 'student'
    `;
    const params = [];

    if (search) {
      query += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR p.title LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY u.created_at DESC';
    const students = db.prepare(query).all(...params);

    res.json({ students });
  } catch (err) {
    console.error('[ADMIN] Students error:', err);
    res.status(500).json({ error: 'Failed to load students' });
  }
});

// POST /api/admin/students — Create a new student account (with optional project assignment)
router.post('/students', async (req, res) => {
  try {
    const db = getDb();
    const { fullName, email, password, projectId, isVerified } = req.body;

    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ error: 'Student full name is required' });
    }

    if (!email || !email.trim()) {
      return res.status(400).json({ error: 'Student email is required' });
    }

    const trimmedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    // Check if email already exists
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(trimmedEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    // If a project is assigned, verify it is available
    if (projectId && projectId.trim()) {
      const project = db.prepare('SELECT id, is_claimed, title FROM projects WHERE id = ?').get(projectId.trim());
      if (!project) {
        return res.status(404).json({ error: 'Selected project was not found' });
      }
      if (project.is_claimed) {
        return res.status(400).json({ error: `Project "${project.title}" is already assigned to another student` });
      }
    }

    const passwordHash = await bcrypt.hash(password.trim(), 12);
    const studentId = uuidv4();
    const verifiedFlag = isVerified !== false ? 1 : 0;

    const createTransaction = db.transaction(() => {
      // 1. Insert user
      db.prepare(`
        INSERT INTO users (id, email, password_hash, full_name, role, is_verified)
        VALUES (?, ?, ?, ?, 'student', ?)
      `).run(studentId, trimmedEmail, passwordHash, fullName.trim(), verifiedFlag);

      // 2. Assign project if specified
      if (projectId && projectId.trim()) {
        db.prepare(`
          UPDATE projects
          SET is_claimed = 1, claimed_by_student_id = ?, claimed_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(studentId, projectId.trim());
      }

      // 3. Insert notification
      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'welcome', 'Welcome to FYP Platform', ?)
      `).run(
        uuidv4(),
        studentId,
        projectId && projectId.trim()
          ? 'Your student account has been created and your FYP project has been assigned by administration. You can now view your weekly milestones and submit progress reports.'
          : 'Your student account has been created by administration. You can now log in and select your FYP project.'
      );

      // 4. Audit log
      db.prepare(`
        INSERT INTO audit_logs (id, actor_id, target_student_id, action_type, payload_diff)
        VALUES (?, ?, ?, 'admin_created_student', ?)
      `).run(
        uuidv4(),
        req.session.userId,
        studentId,
        JSON.stringify({ email: trimmedEmail, fullName: fullName.trim(), projectId: projectId || null })
      );
    });

    createTransaction();

    if (typeof db._save === 'function') {
      db._save();
    }

    res.status(201).json({
      message: 'Student account created successfully',
      studentId
    });
  } catch (err) {
    console.error('[ADMIN] Create student error:', err);
    res.status(500).json({ error: err.message || 'Failed to create student account' });
  }
});

// POST /api/admin/students/:id/unassign — Unassign any project held by student
router.post('/students/:id/unassign', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.params.id;

    const unassignTransaction = db.transaction(() => {
      db.prepare(`
        UPDATE projects
        SET is_claimed = 0, claimed_by_student_id = NULL, claimed_at = NULL
        WHERE claimed_by_student_id = ?
      `).run(studentId);

      // Notify student
      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'project_unassigned', 'FYP Project Unassigned', 'Your previously assigned FYP project has been unassigned by the administration. You may now browse and choose a new project.')
      `).run(uuidv4(), studentId);
    });

    unassignTransaction();

    res.json({ message: 'Project successfully unassigned from student.' });
  } catch (err) {
    console.error('[ADMIN] Unassign student error:', err);
    res.status(500).json({ error: 'Failed to unassign student' });
  }
});

// DELETE /api/admin/students/:id — Delete a student account
router.delete('/students/:id', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.params.id;

    const deleteTransaction = db.transaction(() => {
      // Release any project claimed
      db.prepare(`
        UPDATE projects
        SET is_claimed = 0, claimed_by_student_id = NULL, claimed_at = NULL
        WHERE claimed_by_student_id = ?
      `).run(studentId);

      // Remove submissions, notifications, requests, audit logs, and user
      db.prepare('DELETE FROM submissions WHERE student_id = ?').run(studentId);
      db.prepare('DELETE FROM notifications WHERE recipient_id = ?').run(studentId);
      db.prepare('DELETE FROM project_switch_requests WHERE student_id = ?').run(studentId);
      db.prepare('DELETE FROM audit_logs WHERE actor_id = ? OR target_student_id = ?').run(studentId, studentId);
      db.prepare("DELETE FROM users WHERE id = ? AND role = 'student'").run(studentId);
    });

    deleteTransaction();

    res.json({ message: 'Student deleted successfully' });
  } catch (err) {
    console.error('[ADMIN] Delete student error:', err);
    res.status(500).json({ error: 'Failed to delete student' });
  }
});

// ─── PROJECT SWITCH REQUESTS ────────────────────────────

// GET /api/admin/switch-requests — List all student project switch requests
router.get('/switch-requests', (req, res) => {
  try {
    const db = getDb();
    const { status } = req.query;

    let query = `
      SELECT psr.id, psr.student_id, psr.current_project_id, psr.target_project_id,
             psr.reason, psr.status, psr.admin_notes, psr.created_at, psr.resolved_at,
             u.full_name as student_name, u.email as student_email,
             cp.title as current_project_title, cp.domain as current_project_domain,
             tp.title as target_project_title, tp.domain as target_project_domain,
             tp.is_claimed as target_is_claimed
      FROM project_switch_requests psr
      JOIN users u ON psr.student_id = u.id
      LEFT JOIN projects cp ON psr.current_project_id = cp.id
      JOIN projects tp ON psr.target_project_id = tp.id
    `;
    const params = [];

    if (status) {
      query += ' WHERE psr.status = ?';
      params.push(status);
    }

    query += ' ORDER BY psr.created_at DESC';
    const requests = db.prepare(query).all(...params);
    const pendingCount = requests.filter(r => r.status === 'pending').length;

    res.json({ requests, pendingCount });
  } catch (err) {
    console.error('[ADMIN] Switch requests error:', err);
    res.status(500).json({ error: 'Failed to load switch requests' });
  }
});

// POST /api/admin/switch-requests/:id/approve — Approve a project switch request
router.post('/switch-requests/:id/approve', (req, res) => {
  try {
    const db = getDb();
    const requestId = req.params.id;

    const request = db.prepare(`
      SELECT psr.*, u.full_name as student_name, tp.title as target_title, tp.is_claimed as target_is_claimed
      FROM project_switch_requests psr
      JOIN users u ON psr.student_id = u.id
      JOIN projects tp ON psr.target_project_id = tp.id
      WHERE psr.id = ?
    `).get(requestId);

    if (!request) {
      return res.status(404).json({ error: 'Switch request not found' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: `Request has already been ${request.status}` });
    }

    if (request.target_is_claimed) {
      return res.status(409).json({ error: `Target project "${request.target_title}" has already been claimed by another student` });
    }

    const approveTransaction = db.transaction(() => {
      // 1. Unclaim current project if held
      if (request.current_project_id) {
        db.prepare(`
          UPDATE projects
          SET is_claimed = 0, claimed_by_student_id = NULL, claimed_at = NULL
          WHERE id = ? AND claimed_by_student_id = ?
        `).run(request.current_project_id, request.student_id);
      }

      // 2. Claim target project for student
      db.prepare(`
        UPDATE projects
        SET is_claimed = 1, claimed_by_student_id = ?, claimed_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(request.student_id, request.target_project_id);

      // 3. Mark request as approved
      db.prepare(`
        UPDATE project_switch_requests
        SET status = 'approved', resolved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(requestId);

      // 4. Notify student
      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'switch_approved', 'FYP Project Switch Approved', ?)
      `).run(
        uuidv4(),
        request.student_id,
        `Your request to switch to "${request.target_title}" has been approved by administration. Your new 16-week project implementation roadmap is now active.`
      );

      // 5. Audit log
      db.prepare(`
        INSERT INTO audit_logs (id, actor_id, target_student_id, action_type, payload_diff)
        VALUES (?, ?, ?, 'admin_approved_project_switch', ?)
      `).run(
        uuidv4(),
        req.session.userId,
        request.student_id,
        JSON.stringify({ requestId, from: request.current_project_id, to: request.target_project_id })
      );
    });

    approveTransaction();

    if (typeof db._save === 'function') {
      db._save();
    }

    res.json({ message: `Project switch approved! Student successfully transferred to "${request.target_title}".` });
  } catch (err) {
    console.error('[ADMIN] Approve switch request error:', err);
    res.status(500).json({ error: err.message || 'Failed to approve switch request' });
  }
});

// POST /api/admin/switch-requests/:id/reject — Reject a project switch request
router.post('/switch-requests/:id/reject', (req, res) => {
  try {
    const db = getDb();
    const requestId = req.params.id;
    const { adminNotes } = req.body;

    const request = db.prepare(`
      SELECT psr.*, tp.title as target_title
      FROM project_switch_requests psr
      JOIN projects tp ON psr.target_project_id = tp.id
      WHERE psr.id = ?
    `).get(requestId);

    if (!request) {
      return res.status(404).json({ error: 'Switch request not found' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: `Request has already been ${request.status}` });
    }

    const rejectTransaction = db.transaction(() => {
      db.prepare(`
        UPDATE project_switch_requests
        SET status = 'rejected', admin_notes = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(adminNotes ? adminNotes.trim() : null, requestId);

      const rejectReasonMsg = adminNotes && adminNotes.trim()
        ? `Advisor Notes: "${adminNotes.trim()}"`
        : 'Please contact your faculty coordinator for further details.';

      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'switch_rejected', 'FYP Project Switch Not Approved', ?)
      `).run(
        uuidv4(),
        request.student_id,
        `Your request to switch to "${request.target_title}" was not approved. ${rejectReasonMsg}`
      );

      db.prepare(`
        INSERT INTO audit_logs (id, actor_id, target_student_id, action_type, payload_diff)
        VALUES (?, ?, ?, 'admin_rejected_project_switch', ?)
      `).run(
        uuidv4(),
        req.session.userId,
        request.student_id,
        JSON.stringify({ requestId, reason: adminNotes || null })
      );
    });

    rejectTransaction();

    if (typeof db._save === 'function') {
      db._save();
    }

    res.json({ message: 'Project switch request rejected.' });
  } catch (err) {
    console.error('[ADMIN] Reject switch request error:', err);
    res.status(500).json({ error: 'Failed to reject switch request' });
  }
});

// ─── WEEKLY SUBMISSIONS & AUDIT REVIEW ───────────────────

// GET /api/admin/submissions — List all weekly report submissions
router.get('/submissions', (req, res) => {
  try {
    const db = getDb();
    const { week, status, search } = req.query;

    let query = `
      SELECT s.id, s.student_id, s.project_id, s.week_number, s.markdown_content, s.markdown_path,
             s.submission_status, s.faculty_gate_cleared, s.faculty_remarks, s.faculty_remarks_updated_at,
             s.ai_audit_status, s.ai_progress_score, s.ai_summary, s.ai_missing_tasks, s.ai_faculty_action_needed,
             s.ai_technical_critique, s.submitted_at,
             u.full_name as student_name, u.email as student_email,
             p.title as project_title, p.domain as project_domain
      FROM submissions s
      JOIN users u ON s.student_id = u.id
      JOIN projects p ON s.project_id = p.id
      WHERE 1=1
    `;
    const params = [];

    if (week) {
      query += ' AND s.week_number = ?';
      params.push(parseInt(week));
    }
    if (status) {
      query += ' AND s.submission_status = ?';
      params.push(status);
    }
    if (search) {
      query += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR p.title LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY s.submitted_at DESC';
    const submissions = db.prepare(query).all(...params);

    res.json({ submissions });
  } catch (err) {
    console.error('[ADMIN] Submissions error:', err);
    res.status(500).json({ error: 'Failed to load submissions' });
  }
});

// GET /api/admin/submissions/:id — Get a single submission details
router.get('/submissions/:id', (req, res) => {
  try {
    const db = getDb();
    const submission = db.prepare(`
      SELECT s.*,
             u.full_name as student_name, u.email as student_email,
             p.title as project_title, p.domain as project_domain
      FROM submissions s
      JOIN users u ON s.student_id = u.id
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ?
    `).get(req.params.id);

    if (!submission) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    res.json({ submission });
  } catch (err) {
    console.error('[ADMIN] Get submission error:', err);
    res.status(500).json({ error: 'Failed to load submission' });
  }
});

// PUT /api/admin/submissions/:id/review — Review weekly report submission
router.put('/submissions/:id/review', (req, res) => {
  try {
    const db = getDb();
    const submissionId = req.params.id;
    const { status, remarks, gateCleared } = req.body;

    const existing = db.prepare('SELECT id, student_id, week_number FROM submissions WHERE id = ?').get(submissionId);
    if (!existing) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    const newStatus = status && ['approved', 'resubmission_requested', 'submitted'].includes(status) ? status : 'approved';
    const facultyGateCleared = gateCleared ? 1 : 0;

    db.prepare(`
      UPDATE submissions
      SET submission_status = ?,
          faculty_remarks = ?,
          faculty_gate_cleared = ?,
          faculty_remarks_updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newStatus, remarks ? remarks.trim() : null, facultyGateCleared, submissionId);

    // Create notification for student
    const notifSubject = newStatus === 'approved' 
      ? `Week ${existing.week_number} Report Approved`
      : `Resubmission Requested for Week ${existing.week_number}`;
    const notifBody = remarks ? `Advisor Feedback: ${remarks.trim()}` : `Your Week ${existing.week_number} report status has been updated to ${newStatus}.`;

    db.prepare(`
      INSERT INTO notifications (id, recipient_id, type, subject, body)
      VALUES (?, ?, ?, ?, ?)
    `).run(uuidv4(), existing.student_id, 'submission_review', notifSubject, notifBody);

    res.json({ message: 'Submission reviewed successfully' });
  } catch (err) {
    console.error('[ADMIN] Review submission error:', err);
    res.status(500).json({ error: 'Failed to review submission' });
  }
});

// POST /api/admin/submissions/:id/audit — Manually run or re-run Mistral AI audit on a submission
router.post('/submissions/:id/audit', async (req, res) => {
  try {
    const { runAudit } = require('../services/auditService');
    const submissionId = req.params.id;
    await runAudit(submissionId);

    const db = getDb();
    const updated = db.prepare('SELECT id, ai_audit_status, ai_progress_score, ai_summary, ai_technical_critique FROM submissions WHERE id = ?').get(submissionId);

    res.json({ message: 'Mistral AI audit completed successfully', submission: updated });
  } catch (err) {
    console.error('[ADMIN] Run audit error:', err);
    res.status(500).json({ error: err.message || 'Failed to run AI audit' });
  }
});

// ─── CSV EXPORT ─────────────────────────────────────────

// GET /api/admin/export/csv — Export cohort projects and student assignments as CSV
router.get('/export/csv', (req, res) => {
  try {
    const db = getDb();
    const projects = db.prepare(`
      SELECT p.title, p.domain, p.description, p.is_claimed, p.claimed_at,
             s.full_name as student_name, s.email as student_email
      FROM projects p
      LEFT JOIN users s ON p.claimed_by_student_id = s.id
      ORDER BY p.domain, p.title
    `).all();

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const headers = ['Project Title', 'Domain', 'Description', 'Status', 'Assigned Student Name', 'Student Email', 'Claimed Date'];
    const rows = projects.map(p => [
      escapeCsv(p.title),
      escapeCsv(p.domain),
      escapeCsv(p.description),
      escapeCsv(p.is_claimed ? 'Claimed' : 'Available'),
      escapeCsv(p.student_name || ''),
      escapeCsv(p.student_email || ''),
      escapeCsv(p.claimed_at || '')
    ].join(','));

    const csvContent = [headers.join(','), ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=fyp_projects_cohort.csv');
    res.send(csvContent);
  } catch (err) {
    console.error('[ADMIN] CSV export error:', err);
    res.status(500).json({ error: 'Failed to export CSV' });
  }
});

// ─── SETTINGS & PROFILE ─────────────────────────────────

// GET /api/admin/profile — Get current admin profile
router.get('/profile', (req, res) => {
  try {
    const db = getDb();
    const admin = db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(req.session.userId);
    if (!admin) return res.status(404).json({ error: 'Admin user not found' });
    res.json({ admin });
  } catch (err) {
    console.error('[ADMIN] Get profile error:', err);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

// PUT /api/admin/profile — Update admin display name, email, or password
router.put('/profile', async (req, res) => {
  try {
    const db = getDb();
    const adminId = req.session.userId;
    const { fullName, email, currentPassword, newPassword } = req.body;

    const admin = db.prepare('SELECT * FROM users WHERE id = ?').get(adminId);
    if (!admin) return res.status(404).json({ error: 'Admin not found' });

    if (!currentPassword) {
      return res.status(400).json({ error: 'Current password is required to authorize changes' });
    }

    const validPass = await bcrypt.compare(currentPassword, admin.password_hash);
    if (!validPass) {
      return res.status(401).json({ error: 'Incorrect current password' });
    }

    let newHash = admin.password_hash;
    if (newPassword && newPassword.trim().length >= 8) {
      newHash = await bcrypt.hash(newPassword.trim(), 12);
    }

    const targetEmail = (email || admin.email).trim().toLowerCase();
    const targetName = (fullName || admin.full_name).trim();

    // Check email uniqueness if changed
    if (targetEmail !== admin.email.toLowerCase()) {
      const emailTaken = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(targetEmail, adminId);
      if (emailTaken) {
        return res.status(409).json({ error: 'That email is already in use by another user' });
      }
    }

    db.prepare(`
      UPDATE users
      SET full_name = ?, email = ?, password_hash = ?
      WHERE id = ?
    `).run(targetName, targetEmail, newHash, adminId);

    // Update session
    req.session.userName = targetName;
    req.session.userEmail = targetEmail;

    res.json({ message: 'Profile updated successfully' });
  } catch (err) {
    console.error('[ADMIN] Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// ─── MISTRAL AI SETTINGS ────────────────────────────────

// GET /api/admin/ai-settings — Get current Mistral AI configuration
router.get('/ai-settings', (req, res) => {
  try {
    const db = getDb();
    let apiKey = '';
    let model = 'open-mistral-nemo';

    const keyRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_api_key'").get();
    if (keyRow && keyRow.value && keyRow.value.trim() && keyRow.value !== 'your-mistral-api-key-here') {
      apiKey = keyRow.value.trim();
    } else if (process.env.MISTRAL_API_KEY && process.env.MISTRAL_API_KEY !== 'your-mistral-api-key-here') {
      apiKey = process.env.MISTRAL_API_KEY.trim();
    }

    const modelRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_model'").get();
    if (modelRow && modelRow.value && modelRow.value.trim()) {
      model = modelRow.value.trim();
    }

    res.json({
      hasKey: Boolean(apiKey),
      apiKey,
      model,
      availableModels: [
        { id: 'open-mistral-nemo', name: 'Open Mistral NeMo (Recommended — Fast & Unlimited)', isRecommended: true },
        { id: 'open-mistral-7b', name: 'Open Mistral 7B (Lightweight & Stable)' },
        { id: 'mistral-tiny', name: 'Mistral Tiny (Legacy Fast)' },
        { id: 'codestral-latest', name: 'Codestral (Specialized for Code & Architecture)' },
        { id: 'mistral-small-latest', name: 'Mistral Small (Paid Tier / Quota Required)' },
        { id: 'mistral-large-latest', name: 'Mistral Large (High Precision / Paid Tier)' }
      ]
    });
  } catch (err) {
    console.error('[ADMIN] Get AI settings error:', err);
    res.status(500).json({ error: 'Failed to load AI settings' });
  }
});

// PUT /api/admin/ai-settings — Save Mistral API key and preferred model
router.put('/ai-settings', async (req, res) => {
  try {
    const { apiKey, model } = req.body;
    if (!apiKey || !apiKey.trim()) {
      return res.status(400).json({ error: 'Mistral API key cannot be empty' });
    }

    const cleanedKey = apiKey.trim();
    const cleanedModel = (model || 'open-mistral-nemo').trim();
    const db = getDb();

    // 1. Save to system_config table
    db.prepare(`
      INSERT INTO system_config (key, value, updated_at)
      VALUES ('mistral_api_key', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `).run(cleanedKey);

    db.prepare(`
      INSERT INTO system_config (key, value, updated_at)
      VALUES ('mistral_model', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `).run(cleanedModel);

    if (typeof db._save === 'function') {
      db._save();
    }

    // 2. Update current process memory
    process.env.MISTRAL_API_KEY = cleanedKey;

    // 3. Persist to .env file if available
    try {
      const fs = require('fs');
      const path = require('path');
      const envPath = path.resolve(__dirname, '../../.env');
      if (fs.existsSync(envPath)) {
        let envContent = fs.readFileSync(envPath, 'utf8');
        if (/^MISTRAL_API_KEY=.*$/m.test(envContent)) {
          envContent = envContent.replace(/^MISTRAL_API_KEY=.*$/m, `MISTRAL_API_KEY=${cleanedKey}`);
        } else {
          envContent += `\nMISTRAL_API_KEY=${cleanedKey}\n`;
        }
        fs.writeFileSync(envPath, envContent, 'utf8');
      }
    } catch (fsErr) {
      console.warn('[ADMIN] Could not update .env file:', fsErr.message);
    }

    res.json({
      message: 'Mistral AI settings updated and saved successfully',
      model: cleanedModel
    });
  } catch (err) {
    console.error('[ADMIN] Update AI settings error:', err);
    res.status(500).json({ error: 'Failed to update AI settings' });
  }
});

// POST /api/admin/ai-settings/test — Test connectivity to Mistral AI
router.post('/ai-settings/test', async (req, res) => {
  try {
    const { chatCompletion } = require('../services/mistralClient');
    const db = getDb();

    let { apiKey, model } = req.body;

    if (!apiKey || !apiKey.trim()) {
      const keyRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_api_key'").get();
      if (keyRow && keyRow.value && keyRow.value.trim() && keyRow.value !== 'your-mistral-api-key-here') {
        apiKey = keyRow.value.trim();
      } else {
        apiKey = process.env.MISTRAL_API_KEY;
      }
    }

    if (!apiKey) {
      return res.status(200).json({
        success: false,
        error: 'No Mistral API key found. Please input a key first.'
      });
    }

    if (!model || !model.trim()) {
      const modelRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_model'").get();
      model = (modelRow && modelRow.value && modelRow.value.trim()) || 'open-mistral-nemo';
    }

    const startTime = Date.now();
    const result = await chatCompletion({
      apiKey: apiKey.trim(),
      model: model.trim(),
      messages: [{ role: 'user', content: 'Respond with exactly: "Mistral AI connection is verified and operational."' }],
      maxTokens: 30,
      temperature: 0.1
    });

    const latencyMs = Date.now() - startTime;
    const reply = result?.choices?.[0]?.message?.content?.trim() || 'Connected successfully!';

    res.json({
      success: true,
      message: 'Successfully connected to Mistral AI!',
      model: model.trim(),
      latencyMs,
      reply
    });
  } catch (err) {
    console.error('[ADMIN] Test AI connection error:', err);
    res.status(200).json({
      success: false,
      error: err.message || 'Connection failed',
      statusCode: err.statusCode || err.status || 500,
      details: err.body || null
    });
  }
});

// ─── AI CHATBOT ─────────────────────────────────────────

// POST /api/admin/chat — Admin AI Chatbot (RAG over platform data)
router.post('/chat', async (req, res) => {
  try {
    const { message, history } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }

    const { chatCompletion } = require('../services/mistralClient');
    const db = getDb();

    // 1. Resolve API key
    let apiKey = null;
    try {
      const configRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_api_key'").get();
      if (configRow && configRow.value && configRow.value.trim() && configRow.value !== 'your-mistral-api-key-here') {
        apiKey = configRow.value.trim();
      }
    } catch (e) {}

    if (!apiKey && process.env.MISTRAL_API_KEY && process.env.MISTRAL_API_KEY !== 'your-mistral-api-key-here') {
      apiKey = process.env.MISTRAL_API_KEY.trim();
    }

    if (!apiKey) {
      return res.status(500).json({ error: 'Mistral API key is not configured. Please go to Admin Settings to configure your API key.' });
    }

    // 2. Resolve preferred model and candidate fallback chain
    let preferredModel = 'open-mistral-nemo';
    try {
      const modelRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_model'").get();
      if (modelRow && modelRow.value && modelRow.value.trim()) {
        preferredModel = modelRow.value.trim();
      }
    } catch (e) {}

    const candidateModels = [
      preferredModel,
      'open-mistral-nemo',
      'open-mistral-7b',
      'mistral-tiny',
      'codestral-latest'
    ].filter((m, idx, self) => self.indexOf(m) === idx);

    // ── Gather full platform context ──
    // 1. All students and their projects
    const students = db.prepare(`
      SELECT u.id, u.full_name, u.email, u.is_verified, u.created_at,
             p.title as project_title, p.domain as project_domain, p.is_claimed, p.claimed_at
      FROM users u
      LEFT JOIN projects p ON p.claimed_by_student_id = u.id
      WHERE u.role = 'student'
      ORDER BY u.full_name
    `).all();

    // 2. All projects summary
    const projects = db.prepare(`
      SELECT p.id, p.title, p.domain, p.description, p.is_claimed,
             s.full_name as student_name, s.email as student_email, p.claimed_at
      FROM projects p
      LEFT JOIN users s ON p.claimed_by_student_id = s.id
      ORDER BY p.domain, p.title
    `).all();

    // 3. All submissions with AI audit data
    const submissions = db.prepare(`
      SELECT s.week_number, s.submission_status, s.ai_audit_status, s.ai_progress_score,
             s.ai_summary, s.ai_missing_tasks, s.ai_technical_critique,
             s.faculty_remarks, s.faculty_gate_cleared, s.submitted_at,
             u.full_name as student_name, u.email as student_email,
             p.title as project_title, p.domain as project_domain
      FROM submissions s
      JOIN users u ON s.student_id = u.id
      JOIN projects p ON s.project_id = p.id
      ORDER BY u.full_name, s.week_number
    `).all();

    // 4. Platform stats
    const totalProjects = projects.length;
    const claimedProjects = projects.filter(p => p.is_claimed).length;
    const availableProjects = totalProjects - claimedProjects;
    const totalStudents = students.length;
    const verifiedStudents = students.filter(s => s.is_verified).length;
    const totalSubmissions = submissions.length;
    const approvedSubmissions = submissions.filter(s => s.submission_status === 'approved').length;

    // ── Build system context ──
    let systemContext = `You are the FYP Platform AI Assistant for the admin/faculty advisor. You have complete access to all platform data. Answer the admin's questions accurately using the data provided below. Be concise, professional, and helpful. If asked about a specific student, provide their full details. Format your responses with markdown for readability.

## Platform Overview
- Total Projects: ${totalProjects} (Available: ${availableProjects}, Claimed: ${claimedProjects})
- Total Students: ${totalStudents} (Verified: ${verifiedStudents})
- Total Weekly Submissions: ${totalSubmissions} (Approved: ${approvedSubmissions})

## All Registered Students
`;
    students.forEach((s, i) => {
      systemContext += `${i + 1}. **${s.full_name}** (${s.email}) — Registered: ${s.created_at || 'N/A'}, Verified: ${s.is_verified ? 'Yes' : 'No'}`;
      if (s.project_title) {
        systemContext += `, Project: "${s.project_title}" [${s.project_domain}], Claimed: ${s.claimed_at || 'N/A'}`;
      } else {
        systemContext += `, Project: Not yet chosen`;
      }
      systemContext += '\n';
    });

    systemContext += `\n## All Projects\n`;
    projects.forEach((p, i) => {
      systemContext += `${i + 1}. "${p.title}" [${p.domain}] — ${p.is_claimed ? `Claimed by ${p.student_name} (${p.student_email})` : 'Available'}\n`;
      if (p.description) {
        systemContext += `   Description: ${p.description.substring(0, 200)}\n`;
      }
    });

    systemContext += `\n## All Weekly Submissions\n`;
    if (submissions.length === 0) {
      systemContext += `No submissions yet.\n`;
    } else {
      const groupedSubs = {};
      submissions.forEach(s => {
        const key = s.student_name;
        if (!groupedSubs[key]) groupedSubs[key] = [];
        groupedSubs[key].push(s);
      });

      for (const [studentName, subs] of Object.entries(groupedSubs)) {
        systemContext += `\n### ${studentName} (${subs[0].student_email}) — Project: "${subs[0].project_title}"\n`;
        subs.forEach(s => {
          systemContext += `- Week ${s.week_number}: Status=${s.submission_status}, AI Score=${s.ai_progress_score ?? 'N/A'}`;
          if (s.ai_summary) systemContext += `, AI Summary: ${s.ai_summary.substring(0, 150)}`;
          if (s.faculty_remarks) systemContext += `, Faculty Remarks: ${s.faculty_remarks.substring(0, 100)}`;
          if (s.ai_missing_tasks) systemContext += `, Missing: ${s.ai_missing_tasks.substring(0, 100)}`;
          systemContext += '\n';
        });
      }
    }

    // ── Build messages array ──
    const messages = [{ role: 'system', content: systemContext }];

    if (Array.isArray(history)) {
      const recentHistory = history.slice(-10);
      recentHistory.forEach(h => {
        if (h.role === 'user' || h.role === 'assistant') {
          messages.push({ role: h.role, content: h.content });
        }
      });
    }

    messages.push({ role: 'user', content: message.trim() });

    // ── Call Mistral AI with candidate fallback ──
    let lastError = null;
    let response = null;

    for (const model of candidateModels) {
      try {
        response = await chatCompletion({
          apiKey,
          model,
          messages,
          temperature: 0.3,
          maxTokens: 3000
        });
        if (response?.choices?.[0]?.message?.content) {
          break;
        }
      } catch (err) {
        console.warn(`[ADMIN CHAT] Model ${model} failed (${err.message}). Trying fallback model...`);
        lastError = err;
      }
    }

    if (!response) {
      throw lastError || new Error('All candidate Mistral models failed to respond.');
    }

    const reply = response?.choices?.[0]?.message?.content || 'I was unable to generate a response. Please try again.';

    res.json({ reply });
  } catch (err) {
    console.error('[ADMIN] Chat error:', err);
    res.status(500).json({ error: err.message || 'Failed to process chat message' });
  }
});

module.exports = router;

