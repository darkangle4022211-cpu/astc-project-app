/**
 * Email Notification Service
 * Sends transactional emails via Nodemailer (SMTP)
 */
const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (!transporter) {
    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!host || !user || !pass) {
      console.warn('[EMAIL] SMTP not configured. Emails will be logged to console only.');
      return null;
    }

    transporter = nodemailer.createTransport({
      host,
      port: parseInt(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user, pass }
    });
  }
  return transporter;
}

/**
 * Send an email
 * @param {string} to - Recipient email
 * @param {string} subject - Email subject
 * @param {string} html - HTML body
 */
async function sendEmail(to, subject, html) {
  const transport = getTransporter();
  const from = process.env.SMTP_FROM || 'FYP Platform <noreply@localhost>';

  if (!transport) {
    // Fallback: log to console
    console.log(`[EMAIL-LOG] To: ${to} | Subject: ${subject}`);
    console.log(`[EMAIL-LOG] Body: ${html.substring(0, 200)}...`);
    return { success: true, logged: true };
  }

  try {
    await transport.sendMail({ from, to, subject, html });
    console.log(`[EMAIL] Sent to ${to}: ${subject}`);
    return { success: true };
  } catch (err) {
    console.error(`[EMAIL] Failed to send to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
}

// ─── EMAIL TEMPLATES ─────────────────────────────────────

function wrapTemplate(content) {
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #1a1a2e; color: #e0e0e0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 24px 32px;">
        <h1 style="margin: 0; font-size: 20px; color: white;">🎓 FYP Audit Platform</h1>
      </div>
      <div style="padding: 24px 32px;">
        ${content}
      </div>
      <div style="padding: 16px 32px; background: #16213e; font-size: 12px; color: #888;">
        This is an automated notification from the FYP Milestone & Audit Governance Platform.
      </div>
    </div>
  `;
}

async function sendAccountVerifiedEmail(to, studentName) {
  const html = wrapTemplate(`
    <h2 style="color: #667eea;">Welcome, ${studentName}!</h2>
    <p>Your account has been verified by the department administrator. You can now log in and claim a project topic.</p>
    <p><strong>Next steps:</strong></p>
    <ol>
      <li>Log in to the platform</li>
      <li>Browse available project topics</li>
      <li>Claim your preferred project (first-come, first-served)</li>
    </ol>
  `);
  return sendEmail(to, '✅ Account Verified — FYP Platform', html);
}

async function sendInactivityWarningEmail(to, studentName, daysSince, weekNumber) {
  const html = wrapTemplate(`
    <h2 style="color: #ffa726;">⚠️ Inactivity Alert</h2>
    <p>Hi ${studentName},</p>
    <p>It has been <strong>${daysSince} days</strong> since your last submission. You are expected to submit your <strong>Week ${weekNumber}</strong> report.</p>
    <p style="color: #ff5252;"><strong>Please submit your progress report to avoid falling behind schedule.</strong></p>
  `);
  return sendEmail(to, `⚠️ Inactivity Warning — ${daysSince} days since last submission`, html);
}

async function sendFacultyInactivityAlert(to, facultyName, studentName, studentEmail, daysSince) {
  const html = wrapTemplate(`
    <h2 style="color: #ff5252;">🚨 Student Inactivity Alert</h2>
    <p>Dear ${facultyName},</p>
    <p>Your advisee <strong>${studentName}</strong> (${studentEmail}) has not submitted a progress report in <strong>${daysSince} days</strong>.</p>
    <p>Please follow up with this student to determine if intervention is needed.</p>
  `);
  return sendEmail(to, `🚨 Student Inactive: ${studentName} (${daysSince} days)`, html);
}

async function sendResubmissionRequestEmail(to, studentName, weekNumber, remarks) {
  const html = wrapTemplate(`
    <h2 style="color: #ffa726;">📝 Resubmission Required</h2>
    <p>Hi ${studentName},</p>
    <p>Your <strong>Week ${weekNumber}</strong> submission has been flagged for resubmission by your faculty advisor.</p>
    <div style="background: #16213e; padding: 16px; border-radius: 8px; border-left: 4px solid #ffa726; margin: 16px 0;">
      <p style="margin: 0;"><strong>Faculty Remarks:</strong></p>
      <p style="margin: 8px 0 0 0;">${remarks}</p>
    </div>
    <p>Please address the feedback and resubmit your report.</p>
  `);
  return sendEmail(to, `📝 Resubmission Requested — Week ${weekNumber}`, html);
}

async function sendAuditAlertEmail(to, facultyName, studentName, weekNumber, score) {
  const html = wrapTemplate(`
    <h2 style="color: #ff5252;">🔴 AI Audit Alert — Faculty Action Needed</h2>
    <p>Dear ${facultyName},</p>
    <p>The AI audit for <strong>${studentName}</strong>'s <strong>Week ${weekNumber}</strong> submission has flagged critical issues:</p>
    <div style="background: #16213e; padding: 16px; border-radius: 8px; text-align: center; margin: 16px 0;">
      <p style="font-size: 36px; font-weight: bold; color: #ff5252; margin: 0;">${score.toFixed(1)}</p>
      <p style="color: #888; margin: 4px 0 0 0;">Progress Score / 100</p>
    </div>
    <p>Please review this submission and the audit details in the platform immediately.</p>
  `);
  return sendEmail(to, `🔴 AI Alert: ${studentName} Week ${weekNumber} — Score ${score.toFixed(1)}`, html);
}

async function sendMidtermCongratulationsEmail(to, studentName, projectTitle) {
  const html = wrapTemplate(`
    <div style="text-align:center; margin-bottom: 20px;">
      <span style="font-size: 48px;">🎉 🏛️</span>
    </div>
    <h2 style="color: #667eea; text-align: center;">Congratulations on Reaching Midterms!</h2>
    <p>Dear <strong>${studentName}</strong>,</p>
    <p>Congratulations on reaching the <strong>Midterm milestone (Week 8)</strong> for your Final Year Project <em>"${projectTitle || 'FYP'}"</em>!</p>
    <p>You have demonstrated great consistency, discipline, and dedication across the first half of the semester (Weeks 1 to 8).</p>
    <div style="background: rgba(102, 126, 234, 0.15); border-left: 4px solid #667eea; padding: 14px 18px; border-radius: 6px; margin: 16px 0;">
      <p style="margin: 0; font-weight: 600; color: #e8e8f0;">Next Phase: Midterm Defense & Final Implementation</p>
      <p style="margin: 6px 0 0 0; font-size: 13px; color: #9d9db8;">
        Prepare your interactive prototype demonstration for your faculty advisor. Keep up this momentum as you advance into Week 9 and your final deliverables!
      </p>
    </div>
    <p>Best regards,<br>FYP Governance Committee & Faculty Advisors</p>
  `);
  return sendEmail(to, '🎉 Congratulations on Reaching Midterms! — FYP Platform', html);
}

async function sendProjectCompletedEmail(to, studentName, projectTitle) {
  const html = wrapTemplate(`
    <div style="text-align:center; margin-bottom: 20px;">
      <span style="font-size: 48px;">🎓 🏆</span>
    </div>
    <h2 style="color: #38ef7d; text-align: center;">Congratulations on Completing Your Final Year Project!</h2>
    <p>Dear <strong>${studentName}</strong>,</p>
    <p>A huge congratulations on reaching the finish line! You have successfully completed <strong>all 16 weeks</strong> and finished your Final Year Project <em>"${projectTitle || 'FYP'}"</em>!</p>
    <div style="background: rgba(56, 239, 125, 0.15); border-left: 4px solid #38ef7d; padding: 14px 18px; border-radius: 6px; margin: 16px 0;">
      <p style="margin: 0; font-weight: 600; color: #38ef7d;">All 16 Weeks Completed — Final Viva & Graduation Ready</p>
      <p style="margin: 6px 0 0 0; font-size: 13px; color: #9d9db8;">
        Your complete project deliverables, roadmap milestones, and technical reports are fully accounted for. This marks a monumental milestone in your academic and professional journey.
      </p>
    </div>
    <p>We commend your technical excellence, perseverance, and dedication. Best of luck with your defense presentation and future engineering endeavors!</p>
    <p>Warmest regards,<br>FYP Governance Committee & Faculty Advisors</p>
  `);
  return sendEmail(to, '🏆 Congratulations on Completing Your Final Year Project! — FYP Platform', html);
}

module.exports = {
  sendEmail,
  sendAccountVerifiedEmail,
  sendInactivityWarningEmail,
  sendFacultyInactivityAlert,
  sendResubmissionRequestEmail,
  sendAuditAlertEmail,
  sendMidtermCongratulationsEmail,
  sendProjectCompletedEmail
};
