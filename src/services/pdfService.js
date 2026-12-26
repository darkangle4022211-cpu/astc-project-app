/**
 * PDF Export Service
 * Generates audit dossier PDFs using Puppeteer
 */
const { getDb } = require('../db/database');

let browser = null;

/**
 * Get or create singleton browser instance
 */
async function getBrowser() {
  if (!browser) {
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });
    console.log('[PDF] Browser instance launched');
  }
  return browser;
}

/**
 * Generate a student audit dossier PDF
 * @param {string} studentId
 * @returns {Buffer} PDF buffer
 */
async function generateStudentDossier(studentId) {
  const db = getDb();

  // Gather data
  const student = db.prepare(`
    SELECT id, email, full_name, created_at FROM users WHERE id = ?
  `).get(studentId);

  if (!student) throw new Error('Student not found');

  const project = db.prepare(`
    SELECT p.*, f.full_name as faculty_name
    FROM projects p
    LEFT JOIN users f ON p.assigned_faculty_id = f.id
    WHERE p.claimed_by_student_id = ?
  `).get(studentId);

  const submissions = db.prepare(`
    SELECT * FROM submissions WHERE student_id = ? ORDER BY week_number ASC
  `).all(studentId);

  // Build HTML
  const html = buildDossierHtml(student, project, submissions);

  // Render to PDF
  const b = await getBrowser();
  const page = await b.newPage();

  try {
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '20mm', bottom: '20mm', left: '15mm', right: '15mm' },
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: '<div style="font-size: 9px; width: 100%; text-align: center; color: #888;">FYP Audit Dossier — Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>'
    });
    return Buffer.from(pdfBuffer);
  } finally {
    await page.close();
  }
}

function buildDossierHtml(student, project, submissions) {
  // Progress chart data
  const scores = submissions
    .filter(s => s.ai_progress_score !== null)
    .map(s => ({ week: s.week_number, score: s.ai_progress_score }));

  const maxBarWidth = 300;

  const scoreChart = scores.length > 0
    ? scores.map(s => {
      const width = (s.score / 100) * maxBarWidth;
      const color = s.score >= 70 ? '#4CAF50' : s.score >= 50 ? '#FFA726' : '#FF5252';
      return `<div style="display:flex;align-items:center;margin:4px 0;">
        <span style="width:60px;font-size:12px;">Week ${s.week}</span>
        <div style="background:#eee;width:${maxBarWidth}px;height:20px;border-radius:4px;overflow:hidden;">
          <div style="background:${color};width:${width}px;height:100%;border-radius:4px;"></div>
        </div>
        <span style="margin-left:8px;font-size:12px;font-weight:bold;">${s.score.toFixed(1)}</span>
      </div>`;
    }).join('')
    : '<p style="color:#888;">No AI audit scores available yet.</p>';

  const submissionRows = submissions.map(sub => {
    const statusColor = sub.submission_status === 'approved' ? '#4CAF50'
      : sub.submission_status === 'resubmission_requested' ? '#FFA726' : '#2196F3';
    const score = sub.ai_progress_score !== null ? sub.ai_progress_score.toFixed(1) : '—';
    const gate = (sub.week_number === 8 || sub.week_number === 16)
      ? (sub.faculty_gate_cleared ? '✅ Cleared' : '❌ Pending') : '—';

    let missingTasks = '—';
    if (sub.ai_missing_tasks) {
      try {
        const tasks = JSON.parse(sub.ai_missing_tasks);
        if (tasks.length > 0) missingTasks = tasks.map(t => `• ${t}`).join('<br>');
      } catch (e) { missingTasks = sub.ai_missing_tasks; }
    }

    return `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #ddd;font-weight:bold;">Week ${sub.week_number}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd;"><span style="color:${statusColor};font-weight:bold;">${sub.submission_status}</span></td>
        <td style="padding:8px;border-bottom:1px solid #ddd;text-align:center;">${score}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd;">${gate}</td>
        <td style="padding:8px;border-bottom:1px solid #ddd;font-size:11px;">${sub.submitted_at || '—'}</td>
      </tr>
      ${sub.ai_summary ? `<tr><td colspan="5" style="padding:8px 8px 8px 24px;border-bottom:1px solid #eee;font-size:11px;"><strong>AI Summary:</strong> ${sub.ai_summary}</td></tr>` : ''}
      ${sub.ai_technical_critique ? `<tr><td colspan="5" style="padding:8px 8px 8px 24px;border-bottom:1px solid #eee;font-size:11px;color:#666;"><strong>Technical Critique:</strong> ${sub.ai_technical_critique}</td></tr>` : ''}
      ${missingTasks !== '—' ? `<tr><td colspan="5" style="padding:8px 8px 8px 24px;border-bottom:2px solid #ddd;font-size:11px;color:#e65100;"><strong>Missing Tasks:</strong><br>${missingTasks}</td></tr>` : ''}
      ${sub.faculty_remarks ? `<tr><td colspan="5" style="padding:8px 8px 8px 24px;border-bottom:2px solid #ddd;font-size:11px;color:#1565C0;"><strong>Faculty Remarks:</strong> ${sub.faculty_remarks}</td></tr>` : ''}
    `;
  }).join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #333; line-height: 1.6; }
    h1 { color: #1a1a2e; border-bottom: 3px solid #667eea; padding-bottom: 8px; }
    h2 { color: #667eea; margin-top: 24px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th { background: #667eea; color: white; padding: 10px 8px; text-align: left; font-size: 12px; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .info-item { background: #f5f5f5; padding: 8px 12px; border-radius: 6px; }
    .info-label { font-size: 11px; color: #888; text-transform: uppercase; }
    .info-value { font-weight: bold; margin-top: 2px; }
  </style>
</head>
<body>
  <h1>📋 FYP Audit Dossier</h1>
  <p style="color: #888; font-size: 12px;">Generated: ${new Date().toISOString().split('T')[0]} | CONFIDENTIAL — Faculty Use Only</p>

  <h2>Student Information</h2>
  <div class="info-grid">
    <div class="info-item"><div class="info-label">Name</div><div class="info-value">${student.full_name}</div></div>
    <div class="info-item"><div class="info-label">Email</div><div class="info-value">${student.email}</div></div>
    <div class="info-item"><div class="info-label">Enrolled</div><div class="info-value">${student.created_at}</div></div>
    <div class="info-item"><div class="info-label">Submissions</div><div class="info-value">${submissions.length} / 16 weeks</div></div>
  </div>

  ${project ? `
  <h2>Project Details</h2>
  <div class="info-grid">
    <div class="info-item"><div class="info-label">Title</div><div class="info-value">${project.title}</div></div>
    <div class="info-item"><div class="info-label">Domain</div><div class="info-value">${project.domain}</div></div>
    <div class="info-item"><div class="info-label">Faculty Advisor</div><div class="info-value">${project.faculty_name || 'Unassigned'}</div></div>
    <div class="info-item"><div class="info-label">Claimed</div><div class="info-value">${project.claimed_at || '—'}</div></div>
  </div>
  ` : '<h2>No Project Claimed</h2>'}

  <h2>AI Progress Score Trend</h2>
  ${scoreChart}

  <h2>Weekly Submissions Detail</h2>
  <table>
    <thead>
      <tr>
        <th>Week</th>
        <th>Status</th>
        <th>AI Score</th>
        <th>Gate</th>
        <th>Submitted</th>
      </tr>
    </thead>
    <tbody>
      ${submissionRows || '<tr><td colspan="5" style="padding:16px;text-align:center;color:#888;">No submissions yet</td></tr>'}
    </tbody>
  </table>
</body>
</html>`;
}

/**
 * Close browser on shutdown
 */
async function closeBrowser() {
  if (browser) {
    await browser.close();
    browser = null;
    console.log('[PDF] Browser instance closed');
  }
}

module.exports = { generateStudentDossier, closeBrowser };
