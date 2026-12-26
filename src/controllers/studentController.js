/**
 * Student Controller — Dashboard, Project Claiming, Submissions, Switch Requests
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDb } = require('../db/database');
const { requireAuth, requireRole, requireVerified, checkArchived } = require('../middleware/auth');
const { submissionRules, switchRequestRules, validate } = require('../middleware/validation');

const router = express.Router();

// All student routes require authentication + student role + verified account
router.use(requireAuth, requireRole('student'), requireVerified, checkArchived);

// Configure multer for markdown file uploads
const uploadsDir = path.resolve(__dirname, '../../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const studentDir = path.join(uploadsDir, req.session.userId);
    if (!fs.existsSync(studentDir)) {
      fs.mkdirSync(studentDir, { recursive: true });
    }
    cb(null, studentDir);
  },
  filename: (req, file, cb) => {
    const week = req.body.weekNumber || 'unknown';
    cb(null, `week-${week}-${Date.now()}.md`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.md' && ext !== '.markdown') {
      return cb(new Error('Only .md (Markdown) files are allowed'));
    }
    cb(null, true);
  }
});

// GET /api/student/dashboard — Get student dashboard data
router.get('/dashboard', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;

    // Get claimed project
    const project = db.prepare(`
      SELECT p.*
      FROM projects p
      WHERE p.claimed_by_student_id = ?
    `).get(studentId);

    // If student has a project, fetch all 16 milestone weeks
    if (project) {
      project.milestones = db.prepare(`
        SELECT week_number, expected_tasks
        FROM milestone_roadmaps
        WHERE project_id = ?
        ORDER BY week_number ASC
      `).all(project.id);
    }

    // Get all submissions
    const submissions = db.prepare(`
      SELECT id, week_number, submission_status, submitted_at
      FROM submissions
      WHERE student_id = ?
      ORDER BY week_number ASC
    `).all(studentId);

    // Calculate current week
    let currentWeek = 1;
    for (const sub of submissions) {
      if (sub.submission_status === 'approved' || sub.submission_status === 'submitted') {
        currentWeek = Math.max(currentWeek, sub.week_number + 1);
      }
    }
    currentWeek = Math.min(currentWeek, 16);

    // Get notifications
    const notifications = db.prepare(`
      SELECT id, type, subject, body, sent_at, is_read
      FROM notifications
      WHERE recipient_id = ?
      ORDER BY sent_at DESC LIMIT 15
    `).all(studentId);

    // Check for pending switch request
    const pendingSwitchRequest = db.prepare(`
      SELECT psr.id, psr.reason, psr.created_at, psr.status,
             tp.id as target_project_id, tp.title as target_title, tp.domain as target_domain
      FROM project_switch_requests psr
      JOIN projects tp ON psr.target_project_id = tp.id
      WHERE psr.student_id = ? AND psr.status = 'pending'
    `).get(studentId);

    res.json({
      project,
      submissions,
      currentWeek,
      notifications,
      pendingSwitchRequest: pendingSwitchRequest || null,
      student: {
        id: req.session.userId,
        name: req.session.userName,
        email: req.session.userEmail
      }
    });
  } catch (err) {
    console.error('[STUDENT] Dashboard error:', err);
    res.status(500).json({ error: 'Failed to load dashboard' });
  }
});

// GET /api/student/available-for-switch — Get unclaimed projects available for a switch request
router.get('/available-for-switch', (req, res) => {
  try {
    const db = getDb();
    const projects = db.prepare(`
      SELECT id, title, domain, description
      FROM projects
      WHERE is_claimed = 0
      ORDER BY domain, title
    `).all();

    res.json({ projects });
  } catch (err) {
    console.error('[STUDENT] Available for switch error:', err);
    res.status(500).json({ error: 'Failed to load available projects' });
  }
});

// GET /api/student/projects — Browse available projects with 16-week plans
router.get('/projects', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;

    // Once a student has selected a project, they cannot see or choose any other project
    const existingClaim = db.prepare('SELECT id, title FROM projects WHERE claimed_by_student_id = ?').get(studentId);
    if (existingClaim) {
      return res.json({
        projects: [],
        domains: [],
        alreadyClaimed: true,
        claimedProject: existingClaim,
        message: `You have already selected project "${existingClaim.title}" and cannot view or choose any other project.`
      });
    }

    const { domain, search } = req.query;

    let query = 'SELECT id, title, domain, description FROM projects WHERE is_claimed = 0';
    const params = [];

    if (domain) {
      query += ' AND domain = ?';
      params.push(domain);
    }
    if (search) {
      query += ' AND (title LIKE ? OR description LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY domain, title';
    const projects = db.prepare(query).all(...params);

    // Attach milestones to each project for pop-up preview
    for (const p of projects) {
      p.milestones = db.prepare(`
        SELECT week_number, expected_tasks
        FROM milestone_roadmaps
        WHERE project_id = ?
        ORDER BY week_number ASC
      `).all(p.id);
    }

    // Get unique domains for filter
    const domains = db.prepare('SELECT DISTINCT domain FROM projects WHERE domain IS NOT NULL ORDER BY domain').all();

    res.json({ projects, domains: domains.map(d => d.domain) });
  } catch (err) {
    console.error('[STUDENT] Projects error:', err);
    res.status(500).json({ error: 'Failed to load projects' });
  }
});

// GET /api/student/projects/:id — Get single project details with 16-week plan
router.get('/projects/:id', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;

    // If student already selected a project, they cannot view any other project
    const existingClaim = db.prepare('SELECT id, title FROM projects WHERE claimed_by_student_id = ?').get(studentId);
    if (existingClaim && existingClaim.id !== req.params.id) {
      return res.status(403).json({
        error: `You have already selected project "${existingClaim.title}" and cannot view or choose other projects.`
      });
    }

    const project = db.prepare('SELECT id, title, domain, description, is_claimed FROM projects WHERE id = ?').get(req.params.id);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    project.milestones = db.prepare(`
      SELECT week_number, expected_tasks
      FROM milestone_roadmaps
      WHERE project_id = ?
      ORDER BY week_number ASC
    `).all(project.id);

    res.json(project);
  } catch (err) {
    console.error('[STUDENT] Project details error:', err);
    res.status(500).json({ error: 'Failed to load project details' });
  }
});

// POST /api/student/projects/:id/explain-plan — Mistral AI generates / explains 16-week plan
router.post('/projects/:id/explain-plan', async (req, res) => {
  try {
    const { explainAndGenerate16WeekPlan } = require('../services/mistralPlanService');
    const projectId = req.params.id;
    const result = await explainAndGenerate16WeekPlan(projectId);
    res.json({
      message: 'Mistral AI successfully generated the 16-week implementation plan!',
      weeks: result.weeks,
      source: result.source
    });
  } catch (err) {
    console.error('[STUDENT] Mistral Plan generation error:', err);
    res.status(500).json({ error: err.message || 'Failed to generate 16-week plan with Mistral AI' });
  }
});

// POST /api/student/projects/:id/claim — Claim/take a project
router.post('/projects/:id/claim', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;
    const projectId = req.params.id;

    // Check if student already has a project
    const existingClaim = db.prepare('SELECT id, title FROM projects WHERE claimed_by_student_id = ?').get(studentId);
    if (existingClaim) {
      return res.status(409).json({ error: `You already have taken project: "${existingClaim.title}".` });
    }

    // Check if project is available
    const project = db.prepare('SELECT * FROM projects WHERE id = ? AND is_claimed = 0').get(projectId);
    if (!project) {
      return res.status(409).json({ error: 'This project is no longer available.' });
    }

    // Claim it (transaction for atomicity)
    const claim = db.transaction(() => {
      db.prepare(`
        UPDATE projects SET is_claimed = 1, claimed_by_student_id = ?, claimed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND is_claimed = 0
      `).run(studentId, projectId);

      db.prepare(`
        INSERT INTO audit_logs (id, actor_id, target_student_id, action_type, payload_diff)
        VALUES (?, ?, ?, 'project_claimed', ?)
      `).run(uuidv4(), studentId, studentId, JSON.stringify({ projectId, title: project.title }));
    });

    claim();

    res.json({ message: `Project "${project.title}" taken successfully!` });
  } catch (err) {
    console.error('[STUDENT] Claim error:', err);
    res.status(500).json({ error: 'Failed to take project' });
  }
});

function checkMilestoneCongratulations(db, studentId, weekNumber, project) {
  let congratulatory = null;
  if (weekNumber === 8) {
    congratulatory = {
      type: 'midterm',
      title: '🎉 Congratulations on Reaching Midterms!',
      message: 'You have successfully completed and submitted the first half of your FYP journey (Weeks 1 through 8). Keep up the incredible momentum as you prepare for your Midterm Defense!'
    };

    // Store in notifications table if not already stored
    const existing = db.prepare("SELECT id FROM notifications WHERE recipient_id = ? AND type = 'midterm_congratulations'").get(studentId);
    if (!existing) {
      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'midterm_congratulations', ?, ?)
      `).run(uuidv4(), studentId, congratulatory.title, congratulatory.message);

      const student = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(studentId);
      if (student && student.email) {
        try {
          const emailService = require('../services/emailService');
          emailService.sendMidtermCongratulationsEmail(student.email, student.full_name, project ? project.title : 'FYP');
        } catch (e) {
          console.error('[EMAIL] Failed to send midterm congratulations email:', e.message);
        }
      }
    }
  } else if (weekNumber === 16) {
    congratulatory = {
      type: 'completed',
      title: '🏆 Congratulations on Completing Your Final Year Project!',
      message: 'You have conquered all 16 weeks and finished your entire Final Year Project! Outstanding dedication and achievement on completing your degree milestone!'
    };

    // Store in notifications table if not already stored
    const existing = db.prepare("SELECT id FROM notifications WHERE recipient_id = ? AND type = 'project_completed_congratulations'").get(studentId);
    if (!existing) {
      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'project_completed_congratulations', ?, ?)
      `).run(uuidv4(), studentId, congratulatory.title, congratulatory.message);

      const student = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(studentId);
      if (student && student.email) {
        try {
          const emailService = require('../services/emailService');
          emailService.sendProjectCompletedEmail(student.email, student.full_name, project ? project.title : 'FYP');
        } catch (e) {
          console.error('[EMAIL] Failed to send project completion email:', e.message);
        }
      }
    }
  }
  return congratulatory;
}

// POST /api/student/submit — Submit a weekly report
router.post('/submit', upload.single('report'), submissionRules, validate, (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;
    const weekNumber = parseInt(req.body.weekNumber);

    // Must have a project
    const project = db.prepare('SELECT * FROM projects WHERE claimed_by_student_id = ?').get(studentId);
    if (!project) {
      return res.status(400).json({ error: 'You must claim a project before submitting reports.' });
    }

    // Check sequential submission rule (previous week must be approved or it's week 1)
    if (weekNumber > 1) {
      const prevWeek = db.prepare(`
        SELECT submission_status FROM submissions
        WHERE student_id = ? AND week_number = ?
      `).get(studentId, weekNumber - 1);

      if (!prevWeek) {
        return res.status(400).json({ error: `You must submit Week ${weekNumber - 1} before submitting Week ${weekNumber}.` });
      }
      // Allow submission if previous week is at least submitted (not necessarily approved)
    }

    // Check Week 8 gate (midterm defense must be cleared before Week 9)
    if (weekNumber >= 9) {
      const week8 = db.prepare(`
        SELECT faculty_gate_cleared FROM submissions
        WHERE student_id = ? AND week_number = 8
      `).get(studentId);

      if (!week8 || !week8.faculty_gate_cleared) {
        return res.status(403).json({ error: 'Week 8 Midterm Defense gate must be cleared by your advisor before proceeding to Week 9+.' });
      }
    }

    // Check if already submitted for this week
    const existing = db.prepare('SELECT id, submission_status FROM submissions WHERE student_id = ? AND week_number = ?').get(studentId, weekNumber);

    // Read markdown content
    let markdownContent = '';
    let markdownPath = '';

    if (req.file) {
      markdownPath = req.file.path;
      markdownContent = fs.readFileSync(req.file.path, 'utf-8');
    } else if (req.body.markdownContent) {
      markdownContent = req.body.markdownContent;
      // Save to file
      const studentDir = path.join(uploadsDir, studentId);
      if (!fs.existsSync(studentDir)) fs.mkdirSync(studentDir, { recursive: true });
      markdownPath = path.join(studentDir, `week-${weekNumber}-${Date.now()}.md`);
      fs.writeFileSync(markdownPath, markdownContent, 'utf-8');
    } else {
      return res.status(400).json({ error: 'No report content provided. Upload a .md file or enter markdown content.' });
    }

    const congratulatory = checkMilestoneCongratulations(db, studentId, weekNumber, project);

    if (existing) {
      // Update existing (resubmission)
      if (existing.submission_status !== 'resubmission_requested' && existing.submission_status !== 'submitted') {
        return res.status(400).json({ error: 'This week has already been approved and cannot be resubmitted.' });
      }

      db.prepare(`
        UPDATE submissions
        SET markdown_content = ?, markdown_path = ?, submission_status = 'submitted',
            ai_audit_status = 'processing', submitted_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(markdownContent, markdownPath, existing.id);

      // Trigger AI audit asynchronously in background
      try {
        const auditService = require('../services/auditService');
        auditService.runAudit(existing.id).catch(err => {
          console.error('[STUDENT] Background audit error:', err.message);
        });
      } catch (ae) {}

      res.json({
        message: congratulatory ? congratulatory.title : `Week ${weekNumber} report resubmitted successfully.`,
        congratulatory
      });
    } else {
      // New submission
      const submissionId = uuidv4();
      db.prepare(`
        INSERT INTO submissions (id, student_id, project_id, week_number, markdown_content, markdown_path, ai_audit_status)
        VALUES (?, ?, ?, ?, ?, ?, 'processing')
      `).run(submissionId, studentId, project.id, weekNumber, markdownContent, markdownPath);

      db.prepare(`
        INSERT INTO audit_logs (id, actor_id, target_student_id, action_type, payload_diff)
        VALUES (?, ?, ?, 'submission_created', ?)
      `).run(uuidv4(), studentId, studentId, JSON.stringify({ weekNumber, projectId: project.id }));

      // Trigger AI audit asynchronously in background
      try {
        const auditService = require('../services/auditService');
        auditService.runAudit(submissionId).catch(err => {
          console.error('[STUDENT] Background audit error:', err.message);
        });
      } catch (ae) {}

      res.status(201).json({
        message: congratulatory ? congratulatory.title : `Week ${weekNumber} report submitted successfully.`,
        submissionId,
        congratulatory
      });
    }
  } catch (err) {
    console.error('[STUDENT] Submit error:', err);
    res.status(500).json({ error: 'Submission failed. Please try again.' });
  }
});

// GET /api/student/submissions/:id — View a submission
router.get('/submissions/:id', (req, res) => {
  try {
    const db = getDb();
    const submission = db.prepare(`
      SELECT id, week_number, markdown_content, submission_status, faculty_remarks,
             faculty_gate_cleared, submitted_at, faculty_remarks_updated_at
      FROM submissions
      WHERE id = ? AND student_id = ?
    `).get(req.params.id, req.session.userId);

    if (!submission) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    // Students NEVER see AI audit data
    res.json(submission);
  } catch (err) {
    console.error('[STUDENT] View submission error:', err);
    res.status(500).json({ error: 'Failed to load submission' });
  }
});

// POST /api/student/switch-request — Request project switch
router.post('/switch-request', switchRequestRules, validate, (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;
    const { targetProjectId, reason } = req.body;

    // Check current project
    const currentProject = db.prepare('SELECT id FROM projects WHERE claimed_by_student_id = ?').get(studentId);
    if (!currentProject) {
      return res.status(400).json({ error: 'You do not have a project to switch from.' });
    }

    // Check target is available
    const targetProject = db.prepare('SELECT id, title FROM projects WHERE id = ? AND is_claimed = 0').get(targetProjectId);
    if (!targetProject) {
      return res.status(409).json({ error: 'Target project is not available.' });
    }

    // Check no pending request
    const pending = db.prepare(`
      SELECT id FROM project_switch_requests
      WHERE student_id = ? AND status = 'pending'
    `).get(studentId);
    if (pending) {
      return res.status(409).json({ error: 'You already have a pending switch request.' });
    }

    const requestId = uuidv4();
    db.prepare(`
      INSERT INTO project_switch_requests (id, student_id, current_project_id, target_project_id, reason)
      VALUES (?, ?, ?, ?, ?)
    `).run(requestId, studentId, currentProject.id, targetProjectId, reason);

    if (typeof db._save === 'function') db._save();

    res.status(201).json({ message: 'Switch request submitted. Awaiting admin approval.', requestId });
  } catch (err) {
    console.error('[STUDENT] Switch request error:', err);
    res.status(500).json({ error: 'Failed to submit switch request' });
  }
});

// POST /api/student/propose-project — Student proposes their own custom project
router.post('/propose-project', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;
    const { title, domain, description, reason } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Project title is required.' });
    }
    if (!domain || !domain.trim()) {
      return res.status(400).json({ error: 'Domain is required.' });
    }
    if (!reason || reason.trim().length < 5) {
      return res.status(400).json({ error: 'Please explain why you want to work on this custom project.' });
    }

    // Check if student already has a pending switch or proposal
    const pending = db.prepare(`
      SELECT id FROM project_switch_requests
      WHERE student_id = ? AND status = 'pending'
    `).get(studentId);
    if (pending) {
      return res.status(409).json({ error: 'You already have a pending project request or proposal awaiting admin review.' });
    }

    // Check if student has an existing claimed project
    const currentProject = db.prepare('SELECT id FROM projects WHERE claimed_by_student_id = ?').get(studentId);

    // Create the proposed project in unclaimed state
    const newProjectId = uuidv4();
    const cleanTitle = title.trim();
    const cleanDomain = domain.trim();
    const cleanDesc = (description || '').trim();

    db.prepare(`
      INSERT INTO projects (id, title, domain, description, is_claimed)
      VALUES (?, ?, ?, ?, 0)
    `).run(newProjectId, cleanTitle, cleanDomain, cleanDesc);

    // Submit request to admin
    const requestId = uuidv4();
    const proposalReason = `[Custom Project Proposal] ${reason.trim()}`;
    db.prepare(`
      INSERT INTO project_switch_requests (id, student_id, current_project_id, target_project_id, reason)
      VALUES (?, ?, ?, ?, ?)
    `).run(requestId, studentId, currentProject ? currentProject.id : null, newProjectId, proposalReason);

    if (typeof db._save === 'function') db._save();

    res.status(201).json({
      message: 'Custom project proposal submitted successfully! The admin will review your proposal.',
      projectId: newProjectId,
      requestId
    });
  } catch (err) {
    console.error('[STUDENT] Propose project error:', err);
    res.status(500).json({ error: 'Failed to submit custom project proposal' });
  }
});

// DELETE /api/student/switch-request — Cancel pending switch request or proposal
router.delete('/switch-request', (req, res) => {
  try {
    const db = getDb();
    const studentId = req.session.userId;
    const pending = db.prepare("SELECT * FROM project_switch_requests WHERE student_id = ? AND status = 'pending'").get(studentId);
    if (!pending) {
      return res.status(404).json({ error: 'No pending switch request or proposal found.' });
    }

    // If target project was a custom proposal that is unclaimed, clean it up
    if (pending.reason && pending.reason.startsWith('[Custom Project Proposal]')) {
      db.prepare('DELETE FROM projects WHERE id = ? AND is_claimed = 0').run(pending.target_project_id);
    }

    db.prepare('DELETE FROM project_switch_requests WHERE id = ?').run(pending.id);

    if (typeof db._save === 'function') db._save();

    res.json({ message: 'Pending project request cancelled successfully.' });
  } catch (err) {
    console.error('[STUDENT] Cancel switch request error:', err);
    res.status(500).json({ error: 'Failed to cancel switch request' });
  }
});

module.exports = router;
