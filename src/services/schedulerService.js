/**
 * Scheduler Service — Background inactivity monitoring
 * Checks for inactive students and sends email alerts
 */
const { getDb } = require('../db/database');
const emailService = require('./emailService');

let intervalHandle = null;

/**
 * Start the inactivity check scheduler
 * Runs every 24 hours (configurable)
 */
function start(intervalMs = 24 * 60 * 60 * 1000) {
  console.log('[SCHEDULER] Starting inactivity monitor...');

  // Run once immediately
  checkInactivity().catch(err => console.error('[SCHEDULER] Initial check error:', err));

  // Then on interval
  intervalHandle = setInterval(() => {
    checkInactivity().catch(err => console.error('[SCHEDULER] Check error:', err));
  }, intervalMs);

  console.log(`[SCHEDULER] Running every ${intervalMs / 1000 / 60 / 60} hours`);
}

/**
 * Check all active students for inactivity
 */
async function checkInactivity() {
  const db = getDb();

  // Check if semester is archived
  const config = db.prepare('SELECT value FROM system_config WHERE key = ?').get('semester_archived');
  if (config && config.value === 'true') {
    console.log('[SCHEDULER] Semester archived, skipping check');
    return;
  }

  // Get all verified students with claimed projects
  const students = db.prepare(`
    SELECT u.id, u.email, u.full_name,
           p.id as project_id, p.title as project_title, p.assigned_faculty_id
    FROM users u
    JOIN projects p ON p.claimed_by_student_id = u.id
    WHERE u.role = 'student' AND u.is_verified = 1
  `).all();

  console.log(`[SCHEDULER] Checking ${students.length} active students...`);

  for (const student of students) {
    // Get latest submission
    const latest = db.prepare(`
      SELECT week_number, submitted_at FROM submissions
      WHERE student_id = ?
      ORDER BY week_number DESC
      LIMIT 1
    `).get(student.id);

    const lastDate = latest ? new Date(latest.submitted_at) : new Date(0);
    const daysSince = Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24));
    const nextWeek = latest ? latest.week_number + 1 : 1;

    if (nextWeek > 16) continue; // Completed all weeks

    // Check if we already sent a notification recently (within 3 days)
    const recentNotification = db.prepare(`
      SELECT id FROM notifications
      WHERE recipient_id = ? AND type = 'inactivity_warning'
      AND sent_at > datetime('now', '-3 days')
    `).get(student.id);

    if (daysSince >= 7 && daysSince < 14 && !recentNotification) {
      // 7-day warning to student
      console.log(`[SCHEDULER] 7-day warning for ${student.full_name}`);

      await emailService.sendInactivityWarningEmail(
        student.email, student.full_name, daysSince, nextWeek
      );

      const { v4: uuidv4 } = require('uuid');
      db.prepare(`
        INSERT INTO notifications (id, recipient_id, type, subject, body)
        VALUES (?, ?, 'inactivity_warning', ?, ?)
      `).run(uuidv4(), student.id, `${daysSince}-day inactivity warning`, `Week ${nextWeek} overdue`);

    } else if (daysSince >= 14) {
      // 14-day alert to faculty
      if (student.assigned_faculty_id) {
        const faculty = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(student.assigned_faculty_id);

        const recentFacultyNotif = db.prepare(`
          SELECT id FROM notifications
          WHERE recipient_id = ? AND type = 'faculty_inactivity_alert'
          AND body LIKE ? AND sent_at > datetime('now', '-7 days')
        `).get(student.assigned_faculty_id, `%${student.id}%`);

        if (faculty && !recentFacultyNotif) {
          console.log(`[SCHEDULER] 14-day faculty alert for ${student.full_name}`);

          await emailService.sendFacultyInactivityAlert(
            faculty.email, faculty.full_name, student.full_name, student.email, daysSince
          );

          const { v4: uuidv4 } = require('uuid');
          db.prepare(`
            INSERT INTO notifications (id, recipient_id, type, subject, body)
            VALUES (?, ?, 'faculty_inactivity_alert', ?, ?)
          `).run(uuidv4(), student.assigned_faculty_id, `Student inactive: ${student.full_name}`, `StudentId: ${student.id}, Days: ${daysSince}`);
        }
      }
    }
  }

  console.log('[SCHEDULER] Inactivity check complete');
}

function stop() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
    console.log('[SCHEDULER] Stopped');
  }
}

module.exports = { start, stop, checkInactivity };
