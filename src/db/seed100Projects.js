/**
 * Seed 100 FYP App and Business Ideas from CSV
 * Resets previous projects, submissions, roadmaps, and non-admin users.
 * Inserts all 100 ideas with rich descriptions and baseline 16-week milestones.
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { initDb, getDb } = require('./database');

const CSV_FILE = path.resolve(__dirname, '../../Top_100_App_and_Business_Ideas_BSSE_Students.xlsx - Top 100 Ideas (Master Table).csv');

/**
 * Robust RFC-compliant CSV parser supporting quotes, commas, and multiline cells
 */
function parseCSV(text) {
  const lines = [];
  let row = [];
  let inQuotes = false;
  let curVal = '';

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        curVal += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(curVal.trim());
      curVal = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') i++;
      row.push(curVal.trim());
      if (row.length > 1 || (row.length === 1 && row[0] !== '')) {
        lines.push(row);
      }
      row = [];
      curVal = '';
    } else {
      curVal += char;
    }
  }
  if (curVal || row.length > 0) {
    row.push(curVal.trim());
    lines.push(row);
  }
  return lines;
}

/**
 * Generate a smart 16-week baseline breakdown from a 4-month outline
 */
function generateBaseline16Weeks(roadmap4m, techStack, projectTitle) {
  // Parse Month 1, Month 2, Month 3, Month 4 segments
  let m1 = 'Requirements analysis, environment setup, and architecture specification.';
  let m2 = 'Core backend services, API design, and primary business logic development.';
  let m3 = 'Frontend interface integration, state management, and user dashboard.';
  let m4 = 'Comprehensive testing, bug fixes, deployment, and documentation.';

  if (roadmap4m) {
    const m1Match = roadmap4m.match(/Month 1:\s*([^;]+)/i);
    const m2Match = roadmap4m.match(/Month 2:\s*([^;]+)/i);
    const m3Match = roadmap4m.match(/Month 3:\s*([^;]+)/i);
    const m4Match = roadmap4m.match(/Month 4:\s*([^;.]+)/i);

    if (m1Match) m1 = m1Match[1].trim();
    if (m2Match) m2 = m2Match[1].trim();
    if (m3Match) m3 = m3Match[1].trim();
    if (m4Match) m4 = m4Match[1].trim();
  }

  const stackShort = techStack ? techStack.split(',').slice(0, 3).join(', ') : 'modern web/mobile stack';

  return [
    // Month 1: Weeks 1 - 4
    { week_number: 1, expected_tasks: `Week 1: Problem Definition & Toolchain Setup — Finalize project requirements, configure development repository with CI, and initialize base project with ${stackShort}.` },
    { week_number: 2, expected_tasks: `Week 2: Architectural Design & Schema Modeling — Design database schemas, ER diagrams, REST/GraphQL API specifications, and architectural diagrams.` },
    { week_number: 3, expected_tasks: `Week 3: Foundation Implementation — Build core authentication, authorization, and start: ${m1}.` },
    { week_number: 4, expected_tasks: `Week 4: Month 1 Deliverable Gate — Complete and verify: ${m1}. Conduct initial code review and unit tests for foundation modules.` },

    // Month 2: Weeks 5 - 8
    { week_number: 5, expected_tasks: `Week 5: Core Service Architecture — Initiate development of primary business logic and core components: ${m2}.` },
    { week_number: 6, expected_tasks: `Week 6: External Integration & APIs — Connect external APIs, AI models, or third-party webhooks needed for ${projectTitle}.` },
    { week_number: 7, expected_tasks: `Week 7: Working Prototype Assembly — Complete core functionality: ${m2}. Perform end-to-end data flow validation.` },
    { week_number: 8, expected_tasks: `Week 8: 🏛️ Midterm Evaluation & Working Prototype Gate — Demonstrate functional working prototype with core features running live for academic evaluation.` },

    // Month 3: Weeks 9 - 12
    { week_number: 9, expected_tasks: `Week 9: User Experience & Dashboard — Begin development of frontend UI/UX and management dashboards: ${m3}.` },
    { week_number: 10, expected_tasks: `Week 10: Advanced Features & State Management — Implement real-time updates, metrics, and user feedback mechanisms: ${m3}.` },
    { week_number: 11, expected_tasks: `Week 11: Security Hardening & Edge Cases — Implement input validation, role-based controls, rate limiting, and edge-case handling.` },
    { week_number: 12, expected_tasks: `Week 12: Month 3 Review & System Integration — Integrate frontend with backend services completely, testing overall user journey.` },

    // Month 4: Weeks 13 - 16
    { week_number: 13, expected_tasks: `Week 13: Final Phase Development — Execute final features and billing/monetization flow: ${m4}.` },
    { week_number: 14, expected_tasks: `Week 14: Automated Testing & Performance Optimization — Write integration tests, benchmark response times, and optimize database queries.` },
    { week_number: 15, expected_tasks: `Week 15: Cloud Deployment & User Acceptance — Deploy project to cloud staging/production environment with SSL and monitoring.` },
    { week_number: 16, expected_tasks: `Week 16: 🎓 Final Capstone Defense & Viva — Finalize project documentation, compile IEEE report, and present live defense demo.` },
  ];
}

async function seed() {
  console.log('--- Starting FYP Top 100 Projects & Database Reset ---');

  if (!fs.existsSync(CSV_FILE)) {
    throw new Error(`CSV file not found at: ${CSV_FILE}`);
  }

  const rawCsv = fs.readFileSync(CSV_FILE, 'utf8');
  const rows = parseCSV(rawCsv);
  console.log(`Loaded CSV with ${rows.length} total rows.`);

  const header = rows[0];
  console.log('CSV Header Columns:', header.join(' | '));

  // Initialize DB
  await initDb();
  const db = getDb();

  // Reset existing projects, roadmaps, submissions, switch requests, notifications, and non-admin users
  console.log('Clearing old submissions, switch requests, roadmaps, notifications, and projects...');
  db.exec('DELETE FROM submissions');
  db.exec('DELETE FROM project_switch_requests');
  db.exec('DELETE FROM notifications');
  db.exec('DELETE FROM milestone_roadmaps');
  db.exec('DELETE FROM projects');
  db.exec("DELETE FROM users WHERE role != 'super_admin'");

  // Ensure super admin exists
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'super_admin'").get();
  if (!existingAdmin) {
    const adminHash = bcrypt.hashSync('admin123', 12);
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role, is_verified)
      VALUES (?, 'admin@fyp.local', ?, 'System Administrator', 'super_admin', 1)
    `).run(uuidv4(), adminHash);
    console.log('Created super_admin: admin@fyp.local / admin123');
  }

  // Create default student user for instant testing
  const studentHash = bcrypt.hashSync('student123', 12);
  const studentId = uuidv4();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, role, is_verified)
    VALUES (?, 'student@fyp.local', ?, 'Sample BSSE Student', 'student', 1)
  `).run(studentId, studentHash);
  console.log('Created default student: student@fyp.local / student123');

  // Prepared insert statements
  const insertProject = db.prepare(`
    INSERT INTO projects (id, title, domain, description, is_claimed, claimed_by_student_id, assigned_faculty_id, claimed_at)
    VALUES (?, ?, ?, ?, 0, NULL, NULL, NULL)
  `);

  const insertMilestone = db.prepare(`
    INSERT INTO milestone_roadmaps (id, project_id, week_number, expected_tasks)
    VALUES (?, ?, ?, ?)
  `);

  let count = 0;
  const projectInsertTx = db.transaction(() => {
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length < 5) continue;

      const ideaNum = (row[0] || '').trim();
      const title = (row[1] || '').trim();
      const domain = (row[2] || '').trim();
      const subField = (row[3] || '').trim();
      const problem = (row[4] || '').trim();
      const solution = (row[5] || '').trim();
      const techStack = (row[6] || '').trim();
      const roadmap4m = (row[7] || '').trim();
      const monetization = (row[8] || '').trim();
      const feasibility = (row[9] || '').trim();

      if (!title) continue;

      const projectId = `proj-${ideaNum || i}`;

      const richDescription = [
        subField ? `**Sub-Field**: ${subField}` : '',
        problem ? `\n\n**The Core Problem**:\n${problem}` : '',
        solution ? `\n\n**Solution Architecture & Key Features**:\n${solution}` : '',
        techStack ? `\n\n**5th-Semester Tech Stack**:\n${techStack}` : '',
        roadmap4m ? `\n\n**Original 4-Month Outline**:\n${roadmap4m}` : '',
        (monetization || feasibility) ? `\n\n**Monetization & Feasibility**:\n• Revenue Model: ${monetization || 'N/A'}\n• Blueprint: ${feasibility || 'N/A'}` : ''
      ].join('').trim();

      insertProject.run(projectId, title, domain, richDescription);

      // Generate baseline 16-week roadmap
      const weeks = generateBaseline16Weeks(roadmap4m, techStack, title);
      for (const w of weeks) {
        insertMilestone.run(uuidv4(), projectId, w.week_number, w.expected_tasks);
      }

      count++;
    }
  });

  projectInsertTx();

  console.log(`Successfully seeded ${count} projects and ${count * 16} baseline milestone weeks!`);
  console.log('--- Database Reset & Seed Complete ---');
}

if (require.main === module) {
  seed().catch(err => {
    console.error('Seed error:', err);
    process.exit(1);
  });
}

module.exports = { seed };
