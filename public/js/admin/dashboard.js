/**
 * Admin Dashboard — Simplified FYP Project Management with 16-Week Milestone CSV Import
 */
let currentUser = null;
let allProjects = [];
let allStudents = [];
let allSwitchRequests = [];

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await checkAuth('super_admin');
  if (!currentUser) return;

  setupSidebar(currentUser, 'projects');
  await loadStats();
  await loadProjects();

  document.getElementById('loading').classList.add('hidden');
  document.getElementById('section-projects').classList.remove('hidden');

  // Populate profile form if settings visited
  initProfileForm();

  // Setup submission filters
  const subSearch = document.getElementById('submission-search');
  if (subSearch) subSearch.addEventListener('input', debounce(filterAndRenderSubmissions, 250));
  const subWeek = document.getElementById('submission-week-filter');
  if (subWeek && subWeek.options.length <= 1) {
    for (let w = 1; w <= 16; w++) {
      const opt = document.createElement('option');
      opt.value = w;
      opt.textContent = `Week ${w}`;
      subWeek.appendChild(opt);
    }
    subWeek.addEventListener('change', filterAndRenderSubmissions);
  }
  const subStatus = document.getElementById('submission-status-filter');
  if (subStatus) subStatus.addEventListener('change', filterAndRenderSubmissions);
});

function showSection(name) {
  ['projects', 'students', 'submissions', 'switch-requests', 'settings'].forEach(s => {
    const el = document.getElementById(`section-${s}`);
    if (el) el.classList.add('hidden');
  });

  const target = document.getElementById(`section-${name}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.sidebar-link').forEach(link => {
    link.classList.toggle('active', link.dataset.section === name);
  });

  if (name === 'projects') loadProjects();
  if (name === 'students') loadStudents();
  if (name === 'submissions') loadSubmissions();
  if (name === 'switch-requests') loadSwitchRequests();
  if (name === 'settings') loadProfile();
}
window.showSection = showSection;

// ─── STATS ──────────────────────────────────────────────
async function loadStats() {
  try {
    const stats = await api('/api/admin/stats');
    document.getElementById('stat-total-projects').textContent = stats.totalProjects || 0;
    document.getElementById('stat-available-projects').textContent = stats.availableProjects || 0;
    document.getElementById('stat-claimed-projects').textContent = stats.claimedProjects || 0;
    document.getElementById('stat-total-students').textContent = stats.totalStudents || 0;

    // Update switch requests sidebar badge
    const switchBadge = document.getElementById('switch-requests-badge');
    if (switchBadge) {
      const pending = stats.pendingSwitchRequests || 0;
      if (pending > 0) {
        switchBadge.textContent = pending;
        switchBadge.style.display = 'inline-block';
      } else {
        switchBadge.style.display = 'none';
      }
    }
  } catch (err) {
    console.error('Stats error:', err);
  }
}

// ─── PROJECTS MANAGEMENT ────────────────────────────────
async function loadProjects() {
  try {
    await loadStats();
    const data = await api('/api/admin/projects');
    allProjects = data.projects || [];

    // Populate domain dropdown
    const domainSelect = document.getElementById('project-domain-filter');
    if (domainSelect && domainSelect.options.length <= 1 && data.domains) {
      data.domains.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = d;
        domainSelect.appendChild(opt);
      });
    }

    renderProjectsTable();
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.loadProjects = loadProjects;

function filterProjectsTable() {
  renderProjectsTable();
}
window.filterProjectsTable = filterProjectsTable;

function renderProjectsTable() {
  const container = document.getElementById('projects-table-container');
  if (!container) return;

  const search = (document.getElementById('project-search')?.value || '').toLowerCase().trim();
  const domain = document.getElementById('project-domain-filter')?.value || '';
  const status = document.getElementById('project-status-filter')?.value || '';

  const filtered = allProjects.filter(p => {
    if (domain && p.domain !== domain) return false;
    if (status === 'available' && p.is_claimed) return false;
    if (status === 'claimed' && !p.is_claimed) return false;
    if (search) {
      const matchTitle = (p.title || '').toLowerCase().includes(search);
      const matchDomain = (p.domain || '').toLowerCase().includes(search);
      const matchDesc = (p.description || '').toLowerCase().includes(search);
      const matchStudent = (p.student_name || '').toLowerCase().includes(search) || (p.student_email || '').toLowerCase().includes(search);
      if (!matchTitle && !matchDomain && !matchDesc && !matchStudent) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="icon">📦</div>
        <h3>No projects found</h3>
        <p class="text-muted">Click "+ Add Project" or "📥 Upload CSV" to post new projects.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Project Title</th>
          <th>Domain</th>
          <th>16-Week Plan</th>
          <th>Status</th>
          <th>Claimed By</th>
          <th style="text-align:right;">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${filtered.map(p => `
          <tr>
            <td>
              <div style="font-weight:600;font-size:0.95rem;color:var(--text-primary);">${escapeHtml(p.title)}</div>
              <div style="font-size:0.8rem;color:var(--text-muted);max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${p.description ? escapeHtml(p.description) : 'No description provided.'}
              </div>
            </td>
            <td><span class="badge badge-primary">${escapeHtml(p.domain || 'General')}</span></td>
            <td>
              <button class="btn btn-outline btn-xs" onclick="viewProjectPlan('${p.id}')" title="Click to view 16-week milestone breakdown">
                📋 ${p.milestone_count > 0 ? `${p.milestone_count}/16 Weeks` : 'View Plan'}
              </button>
            </td>
            <td>
              ${p.is_claimed
                ? '<span class="badge badge-success">Claimed</span>'
                : '<span class="badge badge-muted">Available</span>'}
            </td>
            <td>
              ${p.is_claimed ? `
                <div style="font-weight:500;font-size:0.88rem;">${escapeHtml(p.student_name || 'Student')}</div>
                <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(p.student_email || '')}</div>
              ` : '<span class="text-muted" style="font-size:0.85rem;">—</span>'}
            </td>
            <td style="text-align:right;">
              <div style="display:flex;gap:6px;justify-content:flex-end;align-items:center;">
                <button class="btn btn-ghost btn-xs" onclick="viewProjectPlan('${p.id}')" title="View 16-Week Plan">👁️ Plan</button>
                <button class="btn btn-ghost btn-xs" onclick="editProject('${p.id}')" title="Edit Project">✏️</button>
                ${p.is_claimed ? `
                  <button class="btn btn-outline btn-xs text-warning" onclick="unassignProject('${p.id}', '${escapeHtml(p.title)}')" title="Release project back to available pool">🔄 Release</button>
                ` : ''}
                <button class="btn btn-ghost btn-xs text-danger" onclick="deleteProject('${p.id}', '${escapeHtml(p.title)}')" title="Delete Project">🗑️</button>
              </div>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// ─── VIEW 16-WEEK ROADMAP MODAL ─────────────────────────
async function viewProjectPlan(projectId) {
  try {
    const project = await api(`/api/admin/projects/${projectId}`);
    const milestones = project.milestones || [];

    const titleHtml = `
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span>📋</span>
        <span style="font-weight:700;">16-Week Plan: ${escapeHtml(project.title)}</span>
        <span class="badge badge-primary" style="font-size:0.75rem;">${escapeHtml(project.domain)}</span>
      </div>
    `;

    let milestonesHtml = '';
    const milestoneMap = {};
    milestones.forEach(m => {
      milestoneMap[m.week_number] = m.expected_tasks;
    });

    for (let w = 1; w <= 16; w++) {
      const tasks = milestoneMap[w] || '';
      const isMidterm = w === 8;
      const isFinal = w === 16;

      let gateBadge = '';
      let itemClass = 'roadmap-week-item';
      if (isMidterm) {
        gateBadge = '<span class="badge badge-warning" style="font-size:0.7rem;margin-top:4px;display:block;">🏛️ Midterm Gate</span>';
        itemClass += ' highlight-gate';
      } else if (isFinal) {
        gateBadge = '<span class="badge badge-success" style="font-size:0.7rem;margin-top:4px;display:block;">🎓 Final Viva</span>';
        itemClass += ' highlight-gate';
      }

      milestonesHtml += `
        <div class="${itemClass}">
          <div class="week-badge-col">
            <div class="week-badge">Week ${w}</div>
            ${gateBadge}
          </div>
          <div class="week-content-col">
            <div class="week-task-text">
              ${tasks ? escapeHtml(tasks) : '<span class="text-muted" style="font-style:italic;">No tasks defined.</span>'}
            </div>
          </div>
        </div>
      `;
    }

    const bodyHtml = `
      <div class="card mb-md" style="background:var(--bg-tertiary);padding:12px 16px;">
        <div style="font-size:0.8rem;text-transform:uppercase;color:var(--text-muted);font-weight:700;">Description</div>
        <p style="font-size:0.9rem;color:var(--text-primary);margin:4px 0 0 0;line-height:1.5;">
          ${project.description ? escapeHtml(project.description) : 'No description provided.'}
        </p>
      </div>
      <div class="roadmap-timeline" style="max-height:460px;">
        ${milestonesHtml}
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-outline" onclick="editProject('${project.id}')">✏️ Edit This Plan</button>
      <button class="btn btn-ghost" onclick="closeModal()">Close</button>
    `;

    showModal(titleHtml, bodyHtml, footerHtml);
    const modalEl = document.querySelector('.modal');
    if (modalEl) modalEl.classList.add('modal-xl');
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.viewProjectPlan = viewProjectPlan;

// ─── ADD / EDIT PROJECT MODALS ──────────────────────────
const STANDARD_16_WEEKS = [
  "Problem Formulation, Literature Review & Stakeholder Requirements Analysis",
  "System Architecture Design, Component Diagram & Tech Stack Finalization",
  "Database Schema Modeling, API Contracts & Dev Environment Setup",
  "Core Module 1 Implementation: Data Ingestion & Models",
  "Core Module 2 Implementation: Backend Services & Business Logic",
  "UI/UX Wireframes, Frontend Shell & API Client Integration",
  "Integration of Frontend with Core Modules & Initial Unit Testing",
  "Midterm Prototype Defense Preparation & Progress Demonstration",
  "Advanced Feature Implementation & Edge Case Handling",
  "Data Analytics, AI/Model Integration or Business Rule Pipeline",
  "Third-party Services, Authentication, and Notifications Integration",
  "System Optimization, End-to-End Workflow Testing & Bug Fixes",
  "Security Audit, Performance Benchmarking & Error Logging Verification",
  "Final User Acceptance Testing (UAT) & Documentation Drafting",
  "Comprehensive Thesis/Report Writing, User Manual & Code Packaging",
  "Final Viva Voce Presentation, Demo Deployment & Project Sign-Off"
];

function showAddProjectModal() {
  const titleHtml = '<h3>+ Add New FYP Project</h3>';

  let weekRowsHtml = '';
  for (let w = 1; w <= 16; w++) {
    weekRowsHtml += `
      <div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px;">
        <span class="badge badge-muted" style="min-width:70px;padding:8px 6px;text-align:center;">Week ${w}</span>
        <input type="text" id="add-week-${w}" class="form-input" placeholder="Deliverable / tasks for Week ${w}..." style="font-size:0.85rem;">
      </div>
    `;
  }

  const bodyHtml = `
    <form id="add-project-form" onsubmit="handleAddProjectSubmit(event)">
      <div class="form-group">
        <label class="form-label" for="add-proj-title">Project Title <span style="color:#ef4444;">*</span></label>
        <input type="text" id="add-proj-title" class="form-input" placeholder="e.g. Autonomous Traffic Monitoring System" required>
      </div>

      <div class="grid-2" style="gap:14px;">
        <div class="form-group">
          <label class="form-label" for="add-proj-domain">Domain / Field</label>
          <input type="text" id="add-proj-domain" class="form-input" placeholder="e.g. AI / Machine Learning" list="domain-suggestions">
          <datalist id="domain-suggestions">
            <option value="Artificial Intelligence / ML">
            <option value="Web & Cloud Systems">
            <option value="Mobile App Development">
            <option value="Cybersecurity & Networks">
            <option value="IoT & Embedded Systems">
            <option value="Data Science & Big Data">
          </datalist>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="add-proj-desc">Project Scope & Description</label>
        <textarea id="add-proj-desc" class="form-input" rows="3" placeholder="Provide background, core objectives, and required technical deliverables..."></textarea>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin:18px 0 10px 0;">
        <label class="form-label" style="margin:0;font-weight:700;">📅 16-Week Implementation Plan</label>
        <button type="button" class="btn btn-outline btn-xs" onclick="prefillStandardPlan()">
          ⚡ Pre-fill Standard 16-Week Roadmap
        </button>
      </div>

      <div style="max-height:280px;overflow-y:auto;padding-right:6px;border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:10px;background:var(--bg-tertiary);">
        ${weekRowsHtml}
      </div>

      <div class="modal-actions" style="margin-top:18px;">
        <button type="submit" class="btn btn-primary" id="save-proj-btn">Create Project & Save Plan</button>
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
      </div>
    </form>
  `;

  showModal(titleHtml, bodyHtml, '');
  const modalEl = document.querySelector('.modal');
  if (modalEl) modalEl.classList.add('modal-xl');
}
window.showAddProjectModal = showAddProjectModal;

function prefillStandardPlan() {
  for (let w = 1; w <= 16; w++) {
    const input = document.getElementById(`add-week-${w}`) || document.getElementById(`edit-week-${w}`);
    if (input && !input.value.trim()) {
      input.value = STANDARD_16_WEEKS[w - 1] || '';
    }
  }
  showToast('Standard 16-week milestones pre-filled!', 'info');
}
window.prefillStandardPlan = prefillStandardPlan;

async function handleAddProjectSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('save-proj-btn');
  setLoading(btn, true);

  const title = document.getElementById('add-proj-title').value.trim();
  const domain = document.getElementById('add-proj-domain').value.trim() || 'General';
  const description = document.getElementById('add-proj-desc').value.trim();

  const milestones = [];
  for (let w = 1; w <= 16; w++) {
    const val = document.getElementById(`add-week-${w}`)?.value?.trim() || '';
    if (val) {
      milestones.push({ weekNumber: w, expectedTasks: val });
    }
  }

  try {
    const res = await api('/api/admin/projects', {
      method: 'POST',
      body: { title, domain, description, milestones }
    });

    closeModal();
    showToast(res.message || 'Project created successfully', 'success');
    await loadProjects();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading(btn, false);
  }
}
window.handleAddProjectSubmit = handleAddProjectSubmit;

async function editProject(projectId) {
  try {
    const project = await api(`/api/admin/projects/${projectId}`);
    const milestoneMap = {};
    (project.milestones || []).forEach(m => {
      milestoneMap[m.week_number] = m.expected_tasks;
    });

    let weekRowsHtml = '';
    for (let w = 1; w <= 16; w++) {
      const taskVal = escapeHtml(milestoneMap[w] || '');
      weekRowsHtml += `
        <div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px;">
          <span class="badge badge-muted" style="min-width:70px;padding:8px 6px;text-align:center;">Week ${w}</span>
          <input type="text" id="edit-week-${w}" class="form-input" value="${taskVal}" placeholder="Deliverable for Week ${w}..." style="font-size:0.85rem;">
        </div>
      `;
    }

    const titleHtml = `<h3>✏️ Edit Project: ${escapeHtml(project.title)}</h3>`;
    const bodyHtml = `
      <form id="edit-project-form" onsubmit="handleEditProjectSubmit(event, '${project.id}')">
        <div class="form-group">
          <label class="form-label">Project Title</label>
          <input type="text" id="edit-proj-title" class="form-input" value="${escapeHtml(project.title)}" required>
        </div>

        <div class="form-group">
          <label class="form-label">Domain</label>
          <input type="text" id="edit-proj-domain" class="form-input" value="${escapeHtml(project.domain || '')}">
        </div>

        <div class="form-group">
          <label class="form-label">Description</label>
          <textarea id="edit-proj-desc" class="form-input" rows="3">${escapeHtml(project.description || '')}</textarea>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin:18px 0 10px 0;">
          <label class="form-label" style="margin:0;font-weight:700;">📅 16-Week Implementation Plan</label>
          <button type="button" class="btn btn-outline btn-xs" onclick="prefillStandardPlan()">
            ⚡ Pre-fill Standard 16 Weeks
          </button>
        </div>

        <div style="max-height:280px;overflow-y:auto;padding-right:6px;border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:10px;background:var(--bg-tertiary);">
          ${weekRowsHtml}
        </div>

        <div class="modal-actions" style="margin-top:18px;">
          <button type="submit" class="btn btn-primary" id="edit-save-btn">Save Changes</button>
          <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        </div>
      </form>
    `;

    showModal(titleHtml, bodyHtml, '');
    const modalEl = document.querySelector('.modal');
    if (modalEl) modalEl.classList.add('modal-xl');
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.editProject = editProject;

async function handleEditProjectSubmit(e, projectId) {
  e.preventDefault();
  const btn = document.getElementById('edit-save-btn');
  setLoading(btn, true);

  const title = document.getElementById('edit-proj-title').value.trim();
  const domain = document.getElementById('edit-proj-domain').value.trim() || 'General';
  const description = document.getElementById('edit-proj-desc').value.trim();

  const milestones = [];
  for (let w = 1; w <= 16; w++) {
    const val = document.getElementById(`edit-week-${w}`)?.value?.trim() || '';
    milestones.push({ weekNumber: w, expectedTasks: val });
  }

  try {
    const res = await api(`/api/admin/projects/${projectId}`, {
      method: 'PUT',
      body: { title, domain, description, milestones }
    });

    closeModal();
    showToast(res.message || 'Project updated successfully', 'success');
    await loadProjects();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading(btn, false);
  }
}
window.handleEditProjectSubmit = handleEditProjectSubmit;

function unassignProject(projectId, title) {
  showConfirmModal({
    title: 'Unassign Project',
    icon: '🔄',
    message: `Are you sure you want to unassign "${title}"? This will return the project to the available pool for all students.`,
    confirmText: 'Yes, Unassign Project',
    confirmClass: 'btn-warning',
    onConfirm: async () => {
      const res = await api(`/api/admin/projects/${projectId}/unassign`, { method: 'POST' });
      showToast(res.message || 'Project unassigned successfully', 'success');
      await loadProjects();
      await loadStudents();
    }
  });
}
window.unassignProject = unassignProject;

function deleteProject(projectId, title) {
  showConfirmModal({
    title: 'Delete Project',
    icon: '🗑️',
    message: `Are you sure you want to delete project "${title}" and its 16-week milestone roadmap? This cannot be undone.`,
    confirmText: 'Yes, Delete Project',
    confirmClass: 'btn-danger',
    onConfirm: async () => {
      const res = await api(`/api/admin/projects/${projectId}`, { method: 'DELETE' });
      showToast(res.message || 'Project deleted', 'success');
      await loadProjects();
      await loadStudents();
    }
  });
}
window.deleteProject = deleteProject;

// ─── CSV UPLOAD & PARSER WITH 16-WEEK ROADMAP ────────────
let parsedCsvProjects = [];

function showUploadCsvModal() {
  parsedCsvProjects = [];

  const titleHtml = '<h3>📥 Upload Projects CSV (with 16-Week Milestone Plan)</h3>';

  const bodyHtml = `
    <div style="margin-bottom:16px;line-height:1.5;">
      <p style="font-size:0.92rem;color:var(--text-secondary);margin-bottom:12px;">
        Upload a CSV file containing your FYP projects. The CSV can include <strong>Project Title</strong>, <strong>Domain</strong>, <strong>Description</strong>, and <strong>Week 1 through Week 16</strong> deliverables.
      </p>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <button type="button" class="btn btn-outline btn-sm" onclick="downloadSampleCsvTemplate()">
          📥 Download Sample 16-Week CSV Template
        </button>
        <span class="text-muted" style="font-size:0.8rem;">Open in Google Sheets or Excel to match columns</span>
      </div>
    </div>

    <!-- Dropzone / File Picker -->
    <div class="file-dropzone" id="csv-dropzone" onclick="document.getElementById('csv-file-input').click()"
         ondragover="handleCsvDragOver(event)" ondragleave="handleCsvDragLeave(event)" ondrop="handleCsvDrop(event)"
         style="padding:28px 16px;border:2px dashed var(--border-strong);border-radius:var(--radius-lg);text-align:center;cursor:pointer;background:var(--bg-tertiary);">
      <input type="file" id="csv-file-input" accept=".csv,text/csv" style="display:none;" onchange="handleCsvFileSelect(event)">
      <div style="font-size:2.4rem;margin-bottom:8px;">📊</div>
      <div style="font-weight:700;font-size:1rem;color:var(--text-primary);" id="csv-dropzone-title">
        Choose a .csv file or drag & drop here
      </div>
      <div class="text-muted" style="font-size:0.82rem;margin-top:4px;">
        Supports Google Sheets CSV export & Excel CSV
      </div>
    </div>

    <!-- Live Preview Container (populated after CSV selection) -->
    <div id="csv-preview-container" style="display:none;margin-top:18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div style="font-weight:700;font-size:0.95rem;color:var(--text-primary);" id="csv-preview-summary">
          Projects Detected
        </div>
        <span class="badge badge-success" id="csv-row-count-badge">0 Projects</span>
      </div>
      <div style="max-height:260px;overflow-y:auto;border:1px solid var(--border-subtle);border-radius:var(--radius-md);background:var(--bg-primary);">
        <table style="font-size:0.82rem;margin:0;">
          <thead>
            <tr>
              <th>#</th>
              <th>Title</th>
              <th>Domain</th>
              <th>16 Weeks Detected</th>
            </tr>
          </thead>
          <tbody id="csv-preview-tbody"></tbody>
        </table>
      </div>
    </div>

    <div class="modal-actions" style="margin-top:20px;">
      <button type="button" class="btn btn-primary" id="btn-execute-import" style="display:none;" onclick="executeCsvImport()">
        🚀 Import Projects & 16-Week Plans
      </button>
      <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
    </div>
  `;

  showModal(titleHtml, bodyHtml, '');
  const modalEl = document.querySelector('.modal');
  if (modalEl) modalEl.classList.add('modal-xl');
}
window.showUploadCsvModal = showUploadCsvModal;

/**
 * Generate and download a sample CSV template with 16 weeks
 */
function downloadSampleCsvTemplate() {
  const headers = ['Project Title', 'Domain', 'Description'];
  for (let w = 1; w <= 16; w++) {
    headers.push(`Week ${w}`);
  }

  const sampleRow1 = [
    '"Autonomous Drone Navigation with Edge AI"',
    '"Artificial Intelligence"',
    '"Real-time object detection and collision avoidance using ROS and YOLO on drone companion computer."'
  ];
  for (let w = 1; w <= 16; w++) {
    sampleRow1.push(`"${(STANDARD_16_WEEKS[w - 1] || `Week ${w} deliverables`).replace(/"/g, '""')}"`);
  }

  const sampleRow2 = [
    '"Decentralized Academic Credential Verification"',
    '"Blockchain & Web3"',
    '"Smart contract based degree issuance and instant cryptographic verification platform."'
  ];
  for (let w = 1; w <= 16; w++) {
    sampleRow2.push(`"${(STANDARD_16_WEEKS[w - 1] || `Week ${w} tasks`).replace(/"/g, '""')}"`);
  }

  const csvContent = [headers.join(','), sampleRow1.join(','), sampleRow2.join(',')].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', 'fyp_projects_16week_template.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
window.downloadSampleCsvTemplate = downloadSampleCsvTemplate;

function handleCsvDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('csv-dropzone');
  if (dz) dz.style.borderColor = 'var(--color-primary)';
}
function handleCsvDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('csv-dropzone');
  if (dz) dz.style.borderColor = 'var(--border-strong)';
}
function handleCsvDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('csv-dropzone');
  if (dz) dz.style.borderColor = 'var(--border-strong)';

  const dt = e.dataTransfer;
  const files = dt.files;
  if (files && files.length > 0) {
    parseCsvFile(files[0]);
  }
}
function handleCsvFileSelect(e) {
  const files = e.target.files;
  if (files && files.length > 0) {
    parseCsvFile(files[0]);
  }
}
window.handleCsvDragOver = handleCsvDragOver;
window.handleCsvDragLeave = handleCsvDragLeave;
window.handleCsvDrop = handleCsvDrop;
window.handleCsvFileSelect = handleCsvFileSelect;

/**
 * Robust RFC 4180 compliant CSV parser
 */
function parseCsvText(text) {
  const lines = [];
  let row = [''];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '"') {
      if (inQuotes && next === '"') {
        row[row.length - 1] += '"';
        i++; // skip escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      row.push('');
    } else if ((c === '\r' || c === '\n') && !inQuotes) {
      if (c === '\r' && next === '\n') i++;
      lines.push(row);
      row = [''];
    } else {
      row[row.length - 1] += c;
    }
  }
  if (row.length > 1 || row[0] !== '') {
    lines.push(row);
  }
  return lines;
}

function parseCsvFile(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const text = e.target.result;
      const rawRows = parseCsvText(text);

      if (rawRows.length < 2) {
        showToast('CSV file is empty or has no header row', 'error');
        return;
      }

      // First row: Headers
      const headers = rawRows[0].map(h => (h || '').trim().toLowerCase());

      // Helper to find column index matching variations
      const findCol = (variations) => {
        return headers.findIndex(h => {
          const clean = h.replace(/[^a-z0-9]/g, '');
          return variations.some(v => clean === v.replace(/[^a-z0-9]/g, ''));
        });
      };

      const titleIdx = findCol(['title', 'projecttitle', 'project', 'topic', 'name']);
      const domainIdx = findCol(['domain', 'category', 'field', 'track', 'area']);
      const descIdx = findCol(['description', 'projectdescription', 'details', 'overview', 'scope', 'summary']);

      if (titleIdx === -1) {
        showToast('Could not find a "Project Title" or "Title" column in CSV header.', 'error');
        return;
      }

      // Find week 1..16 columns
      const weekIndices = {};
      for (let w = 1; w <= 16; w++) {
        const idx = findCol([
          `week${w}`, `week0${w}`, `w${w}`, `w0${w}`,
          `week_${w}`, `week_${w}`, `wk${w}`
        ]);
        if (idx !== -1) {
          weekIndices[w] = idx;
        }
      }

      // Check if there is a single combined roadmap/plan column
      const combinedPlanIdx = findCol(['16weekplan', 'weeklyplan', 'roadmap', 'plan', 'tasks']);

      parsedCsvProjects = [];

      for (let i = 1; i < rawRows.length; i++) {
        const row = rawRows[i];
        if (!row || row.length === 0) continue;

        const title = (row[titleIdx] || '').trim();
        if (!title) continue;

        const domain = domainIdx !== -1 && row[domainIdx] ? row[domainIdx].trim() : 'General';
        const description = descIdx !== -1 && row[descIdx] ? row[descIdx].trim() : '';

        // Extract 16 weeks
        const weeks = {};
        for (let w = 1; w <= 16; w++) {
          if (weekIndices[w] !== undefined && row[weekIndices[w]]) {
            weeks[`week${w}`] = row[weekIndices[w]].trim();
          } else if (combinedPlanIdx !== -1 && row[combinedPlanIdx]) {
            // Check if combined plan text mentions "Week 1:", etc.
            const planText = row[combinedPlanIdx];
            const match = planText.match(new RegExp(`Week\\s*${w}[:\\-\\s]+([^\\n]+)`, 'i'));
            if (match && match[1]) {
              weeks[`week${w}`] = match[1].trim();
            }
          }
        }

        parsedCsvProjects.push({
          title,
          domain,
          description,
          weeks
        });
      }

      if (parsedCsvProjects.length === 0) {
        showToast('No project rows found in CSV.', 'warning');
        return;
      }

      // Show preview
      renderCsvPreview(file.name);
    } catch (err) {
      console.error('CSV parse error:', err);
      showToast('Failed to parse CSV file: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
}

function renderCsvPreview(fileName) {
  const container = document.getElementById('csv-preview-container');
  const tbody = document.getElementById('csv-preview-tbody');
  const summary = document.getElementById('csv-preview-summary');
  const countBadge = document.getElementById('csv-row-count-badge');
  const importBtn = document.getElementById('btn-execute-import');
  const dropzoneTitle = document.getElementById('csv-dropzone-title');

  if (dropzoneTitle) {
    dropzoneTitle.innerHTML = `📄 Selected: <strong>${escapeHtml(fileName)}</strong>`;
  }

  container.style.display = 'block';
  importBtn.style.display = 'inline-block';
  countBadge.textContent = `${parsedCsvProjects.length} Projects Ready`;

  tbody.innerHTML = parsedCsvProjects.slice(0, 10).map((p, idx) => {
    const weekCount = Object.keys(p.weeks || {}).length;
    return `
      <tr>
        <td style="color:var(--text-muted);">${idx + 1}</td>
        <td><strong>${escapeHtml(p.title)}</strong></td>
        <td><span class="badge badge-primary" style="font-size:0.72rem;">${escapeHtml(p.domain)}</span></td>
        <td>
          <span class="badge ${weekCount >= 10 ? 'badge-success' : 'badge-outline'}" style="font-size:0.72rem;">
            ${weekCount} / 16 Weeks
          </span>
        </td>
      </tr>
    `;
  }).join('');

  if (parsedCsvProjects.length > 10) {
    tbody.innerHTML += `
      <tr>
        <td colspan="4" style="text-align:center;color:var(--text-muted);font-style:italic;">
          + ${parsedCsvProjects.length - 10} more projects...
        </td>
      </tr>
    `;
  }
}

async function executeCsvImport() {
  if (parsedCsvProjects.length === 0) return;
  const btn = document.getElementById('btn-execute-import');
  setLoading(btn, true);

  try {
    const res = await api('/api/admin/projects/import', {
      method: 'POST',
      body: { projects: parsedCsvProjects }
    });

    closeModal();
    showToast(res.message || 'Projects and 16-week milestone plans imported!', 'success');
    await loadProjects();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading(btn, false);
  }
}
window.executeCsvImport = executeCsvImport;

// ─── STUDENTS OVERVIEW ──────────────────────────────────
async function loadStudents() {
  try {
    const data = await api('/api/admin/students');
    allStudents = data.students || [];
    renderStudentsTable();
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.loadStudents = loadStudents;

function filterStudentsTable() {
  renderStudentsTable();
}
window.filterStudentsTable = filterStudentsTable;

function renderStudentsTable() {
  const container = document.getElementById('students-table-container');
  if (!container) return;

  const search = (document.getElementById('student-search')?.value || '').toLowerCase().trim();

  const filtered = allStudents.filter(s => {
    if (!search) return true;
    return (s.full_name || '').toLowerCase().includes(search) ||
           (s.email || '').toLowerCase().includes(search) ||
           (s.project_title || '').toLowerCase().includes(search);
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="icon">👥</div>
        <h3>No students registered yet</h3>
        <p class="text-muted">Students who register or are added by admin will appear here along with their selected project.</p>
        <button class="btn btn-primary" onclick="openAddStudentModal()" style="margin-top:14px;">
          ➕ Add First Student
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Student Name</th>
          <th>Email</th>
          <th>Registered</th>
          <th>Assigned FYP Project</th>
          <th style="text-align:right;">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${filtered.map(s => `
          <tr>
            <td>
              <div style="display:flex;align-items:center;gap:6px;">
                <strong>${escapeHtml(s.full_name)}</strong>
                ${s.is_verified ? '<span class="badge badge-success" style="font-size:0.65rem;">Verified</span>' : '<span class="badge badge-warning" style="font-size:0.65rem;">Unverified</span>'}
              </div>
            </td>
            <td>${escapeHtml(s.email)}</td>
            <td class="text-muted" style="font-size:0.85rem;">${formatDate(s.created_at)}</td>
            <td>
              ${s.project_title ? `
                <div style="font-weight:600;color:var(--text-primary);font-size:0.9rem;">${escapeHtml(s.project_title)}</div>
                <span class="badge badge-primary" style="font-size:0.7rem;">${escapeHtml(s.project_domain || 'General')}</span>
              ` : '<span class="badge badge-muted">Not yet chosen</span>'}
            </td>
            <td style="text-align:right;">
              <div style="display:flex;gap:6px;justify-content:flex-end;">
                ${s.project_id ? `
                  <button class="btn btn-outline btn-xs text-warning" onclick="unassignStudent('${s.id}', '${escapeHtml(s.full_name)}')" title="Unassign project">🔄 Unassign Project</button>
                ` : ''}
                <button class="btn btn-ghost btn-xs text-danger" onclick="deleteStudent('${s.id}', '${escapeHtml(s.full_name)}')" title="Delete student account">🗑️</button>
              </div>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// ─── ADD STUDENT MODAL ──────────────────────────────────
async function openAddStudentModal() {
  let availableProjects = [];
  try {
    const res = await api('/api/admin/projects');
    availableProjects = (res.projects || []).filter(p => !p.is_claimed);
  } catch (e) {
    console.warn('Could not load projects for add student modal:', e);
  }

  const projectOptionsHtml = availableProjects.map(p => {
    const domainTag = p.domain ? `[${p.domain}] ` : '';
    const fullText = `${domainTag}${p.title}`;
    const truncated = fullText.length > 70 ? fullText.substring(0, 68) + '...' : fullText;
    return `<option value="${p.id}">${escapeHtml(truncated)}</option>`;
  }).join('');

  const bodyHtml = `
    <form id="add-student-form" onsubmit="handleAddStudentSubmit(event)">
      <div class="form-group">
        <label class="form-label" for="new-student-name">Full Name <span style="color:#ef4444;">*</span></label>
        <input type="text" id="new-student-name" class="form-input" required placeholder="e.g. John Doe or Jane Smith">
      </div>

      <div class="form-group">
        <label class="form-label" for="new-student-email">Email / Username <span style="color:#ef4444;">*</span></label>
        <input type="email" id="new-student-email" class="form-input" required placeholder="e.g. student@fyp.local or student@university.edu">
        <span class="text-muted" style="font-size:0.78rem;">Student will use this email or username to sign in to the platform.</span>
      </div>

      <div class="form-group">
        <label class="form-label" for="new-student-password">Password <span style="color:#ef4444;">*</span></label>
        <div style="display:flex;gap:8px;">
          <input type="text" id="new-student-password" class="form-input" required minlength="6" value="student123" placeholder="Enter password (min 6 chars)" style="font-family:monospace;">
          <button type="button" class="btn btn-outline" onclick="generateRandomStudentPassword()" title="Generate Random Password" style="white-space:nowrap;padding:0 12px;">
            🎲 Generate
          </button>
        </div>
        <span class="text-muted" style="font-size:0.78rem;">Initial password for student (can be changed by student in settings).</span>
      </div>

      <div class="form-group">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <label class="form-label" for="new-student-project" style="margin:0;">Assign FYP Project</label>
          <span class="badge badge-muted" style="font-size:0.72rem;font-weight:normal;">Optional</span>
        </div>
        <select id="new-student-project" class="form-input form-select">
          <option value="">— Leave Unassigned (Student chooses upon login) —</option>
          ${projectOptionsHtml}
        </select>
        <div class="form-hint" style="font-size:0.78rem;margin-top:5px;">
          ${availableProjects.length > 0 ? `💡 ${availableProjects.length} unclaimed projects available to allocate immediately.` : 'No unassigned projects currently available.'}
        </div>
      </div>

      <div class="form-group" style="margin-top:14px;">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.9rem;">
          <input type="checkbox" id="new-student-verified" checked style="width:16px;height:16px;accent-color:var(--color-primary);">
          <span>Mark account as <strong>Verified</strong> (permits immediate sign-in)</span>
        </label>
      </div>

      <div class="modal-actions" style="margin-top:24px;display:flex;gap:10px;justify-content:flex-end;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary" id="btn-submit-add-student">
          ➕ Create Student Account
        </button>
      </div>
    </form>
  `;

  showModal('➕ Add New Student', bodyHtml, '');
}
window.openAddStudentModal = openAddStudentModal;

function generateRandomStudentPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789!@#$';
  let pass = '';
  for (let i = 0; i < 8; i++) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const input = document.getElementById('new-student-password');
  if (input) input.value = pass;
}
window.generateRandomStudentPassword = generateRandomStudentPassword;

async function handleAddStudentSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-add-student');
  const fullName = document.getElementById('new-student-name')?.value.trim();
  const email = document.getElementById('new-student-email')?.value.trim();
  const password = document.getElementById('new-student-password')?.value;
  const projectId = document.getElementById('new-student-project')?.value;
  const isVerified = document.getElementById('new-student-verified')?.checked ?? true;

  if (!fullName || !email || !password) {
    showToast('Please fill out all required fields', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:12px;height:12px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Creating Student...';
  }

  try {
    const res = await api('/api/admin/students', {
      method: 'POST',
      body: { fullName, email, password, projectId, isVerified }
    });

    closeModal();
    showToast(res.message || 'Student account created successfully!', 'success');
    await loadStudents();
    await loadStats();
    await loadProjects();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '➕ Create Student Account';
    }
  }
}
window.handleAddStudentSubmit = handleAddStudentSubmit;

function unassignStudent(studentId, name) {
  showConfirmModal({
    title: 'Unassign Project from Student',
    icon: '🔄',
    message: `Unassign the FYP project from student "${name}"? The project will be returned to the available pool and the student will be able to select another project.`,
    confirmText: 'Yes, Unassign Project',
    confirmClass: 'btn-warning',
    onConfirm: async () => {
      const res = await api(`/api/admin/students/${studentId}/unassign`, { method: 'POST' });
      showToast(res.message || 'Project unassigned from student', 'success');
      await loadStudents();
      await loadProjects();
    }
  });
}
window.unassignStudent = unassignStudent;

function deleteStudent(studentId, name) {
  showConfirmModal({
    title: 'Delete Student Account',
    icon: '🗑️',
    message: `Are you sure you want to delete student "${name}"? This will unclaim any assigned project, remove all submissions and records, and permanently delete the account.`,
    confirmText: 'Yes, Delete Student',
    confirmClass: 'btn-danger',
    onConfirm: async () => {
      const res = await api(`/api/admin/students/${studentId}`, { method: 'DELETE' });
      showToast(res.message || 'Student deleted successfully', 'success');
      await loadStudents();
      await loadProjects();
    }
  });
}
window.deleteStudent = deleteStudent;

// ─── SETTINGS & PROFILE ─────────────────────────────────
async function loadProfile() {
  try {
    const data = await api('/api/admin/profile');
    if (data.admin) {
      document.getElementById('profile-name').value = data.admin.full_name || '';
      document.getElementById('profile-email').value = data.admin.email || '';
    }
  } catch (err) {
    console.error('Profile load error:', err);
  }
}

function initProfileForm() {
  if (currentUser) {
    const nameEl = document.getElementById('profile-name');
    const emailEl = document.getElementById('profile-email');
    if (nameEl && !nameEl.value) nameEl.value = currentUser.fullName || '';
    if (emailEl && !emailEl.value) emailEl.value = currentUser.email || '';
  }
}

async function handleProfileUpdate(e) {
  e.preventDefault();
  const btn = document.getElementById('save-profile-btn');
  setLoading(btn, true);

  const fullName = document.getElementById('profile-name').value.trim();
  const email = document.getElementById('profile-email').value.trim();
  const currentPassword = document.getElementById('profile-current-pass').value;
  const newPassword = document.getElementById('profile-new-pass').value;
  const confirmPassword = document.getElementById('profile-confirm-pass').value;

  if (newPassword && newPassword !== confirmPassword) {
    showToast('New passwords do not match.', 'error');
    setLoading(btn, false);
    return;
  }

  try {
    const res = await api('/api/admin/profile', {
      method: 'PUT',
      body: { fullName, email, currentPassword, newPassword }
    });

    showToast(res.message || 'Profile updated successfully', 'success');
    document.getElementById('profile-current-pass').value = '';
    document.getElementById('profile-new-pass').value = '';
    document.getElementById('profile-confirm-pass').value = '';
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoading(btn, false);
  }
}
window.handleProfileUpdate = handleProfileUpdate;

// ─── WEEKLY SUBMISSIONS MANAGEMENT & REVIEW ─────────────
let allSubmissions = [];

async function loadSubmissions() {
  try {
    const data = await api('/api/admin/submissions');
    allSubmissions = data.submissions || [];
    filterAndRenderSubmissions();
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.loadSubmissions = loadSubmissions;

function filterAndRenderSubmissions() {
  const tbody = document.getElementById('submissions-table-body');
  const countBadge = document.getElementById('submissions-count-badge');
  if (!tbody) return;

  const search = (document.getElementById('submission-search')?.value || '').toLowerCase().trim();
  const week = document.getElementById('submission-week-filter')?.value || '';
  const status = document.getElementById('submission-status-filter')?.value || '';

  const filtered = allSubmissions.filter(s => {
    if (week && String(s.week_number) !== String(week)) return false;
    if (status && s.submission_status !== status) return false;
    if (search) {
      const matchStudent = (s.student_name || '').toLowerCase().includes(search) || (s.student_email || '').toLowerCase().includes(search);
      const matchProj = (s.project_title || '').toLowerCase().includes(search);
      if (!matchStudent && !matchProj) return false;
    }
    return true;
  });

  if (countBadge) countBadge.textContent = `${filtered.length} Submissions`;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted" style="padding:32px;">No student weekly submissions found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(s => {
    let statusBadge = '<span class="badge badge-primary">Submitted</span>';
    if (s.submission_status === 'approved') statusBadge = '<span class="badge badge-success">✓ Approved</span>';
    else if (s.submission_status === 'resubmission_requested') statusBadge = '<span class="badge badge-danger">⚠️ Resubmission</span>';

    let aiBadge = '<span class="badge badge-muted">Pending</span>';
    if (s.ai_audit_status === 'processing') aiBadge = '<span class="badge badge-warning">⚡ Processing...</span>';
    else if (s.ai_audit_status === 'completed') {
      const score = Math.round(s.ai_progress_score || 0);
      const color = score >= 75 ? 'badge-success' : score >= 50 ? 'badge-warning' : 'badge-danger';
      aiBadge = `<span class="badge ${color}">${score}/100</span>`;
    } else if (s.ai_audit_status === 'failed') {
      aiBadge = '<span class="badge badge-muted">Failed</span>';
    }

    return `
      <tr>
        <td>
          <strong>${escapeHtml(s.student_name)}</strong>
          <div class="text-muted" style="font-size:0.8rem;">${escapeHtml(s.student_email)}</div>
        </td>
        <td>
          <div style="font-size:0.88rem;font-weight:600;max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${escapeHtml(s.project_title)}
          </div>
          <span class="badge badge-outline" style="font-size:0.75rem;">${escapeHtml(s.project_domain)}</span>
        </td>
        <td>
          <span class="badge badge-outline">Week ${s.week_number}</span>
          ${s.week_number === 8 ? '<span class="badge badge-warning" style="font-size:0.7rem;display:block;margin-top:4px;">Midterm Gate</span>' : ''}
          ${s.week_number === 16 ? '<span class="badge badge-success" style="font-size:0.7rem;display:block;margin-top:4px;">Final Viva</span>' : ''}
        </td>
        <td>${aiBadge}</td>
        <td>${statusBadge}</td>
        <td style="font-size:0.85rem;color:var(--text-muted);">${s.submitted_at ? formatDate(s.submitted_at) : 'N/A'}</td>
        <td>
          <button class="btn btn-primary btn-sm" onclick="openReviewModal('${s.id}')">
            Review & Remarks
          </button>
        </td>
      </tr>
    `;
  }).join('');
}
window.filterAndRenderSubmissions = filterAndRenderSubmissions;

async function openReviewModal(submissionId) {
  try {
    const data = await api(`/api/admin/submissions/${submissionId}`);
    const sub = data.submission;
    if (!sub) return;

    const titleHtml = `
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span>📝</span>
        <span style="font-weight:700;">Review Week ${sub.week_number} Report: ${escapeHtml(sub.student_name)}</span>
        <span class="badge badge-primary">${escapeHtml(sub.project_title)}</span>
      </div>
    `;

    const bodyHtml = `
      <!-- AI Audit Card -->
      ${sub.ai_audit_status === 'completed' ? `
        <div class="card mb-md" style="background:rgba(234, 88, 12, 0.05);border:1px solid rgba(234, 88, 12, 0.3);padding:14px 16px;border-radius:var(--radius-md);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
            <div style="font-weight:700;font-size:0.9rem;display:flex;align-items:center;gap:6px;color:#ea580c;">
              <span>🤖</span> Mistral AI Audit Breakdown
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="badge ${sub.ai_progress_score >= 70 ? 'badge-success' : 'badge-warning'}" style="font-size:0.85rem;">
                Score: ${Math.round(sub.ai_progress_score || 0)} / 100
              </span>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-run-audit" onclick="triggerAdminAudit('${sub.id}')" title="Re-evaluate with Mistral AI">
                🔄 Re-run AI Audit
              </button>
            </div>
          </div>
          <div style="font-size:0.9rem;line-height:1.5;margin-bottom:6px;">
            <strong>Technical Summary:</strong> ${escapeHtml(sub.ai_summary || 'N/A')}
          </div>
          ${sub.ai_technical_critique ? `
            <div style="font-size:0.88rem;line-height:1.5;color:var(--text-secondary);margin-top:6px;">
              <strong>Critique for Advisor:</strong> ${escapeHtml(sub.ai_technical_critique)}
            </div>
          ` : ''}
        </div>
      ` : `
        <div class="card mb-md" style="background:rgba(234, 88, 12, 0.05);border:1px solid rgba(234, 88, 12, 0.3);padding:14px 16px;border-radius:var(--radius-md);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div>
              <span style="font-weight:700;color:#ea580c;font-size:0.9rem;">🤖 Mistral AI Audit:</span>
              <span class="badge ${sub.ai_audit_status === 'failed' ? 'badge-danger' : 'badge-warning'}" style="margin-left:6px;">
                ${sub.ai_audit_status || 'Pending'}
              </span>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-run-audit" onclick="triggerAdminAudit('${sub.id}')">
              ⚡ Run Mistral AI Audit Now
            </button>
          </div>
          <div class="text-muted mt-sm" style="font-size:0.82rem;">
            Run an independent AI assessment evaluating technical depth, roadmap milestones, and potential blockers.
          </div>
        </div>
      `}

      <!-- Student's Markdown Report -->
      <div class="card mb-md" style="background:var(--bg-tertiary);padding:14px 16px;max-height:260px;overflow-y:auto;">
        <div style="font-weight:700;font-size:0.82rem;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;">
          📄 Student Submitted Report Content:
        </div>
        <pre style="white-space:pre-wrap;font-family:monospace;font-size:0.88rem;color:var(--text-primary);margin:0;">${escapeHtml(sub.markdown_content || '(No markdown content)')}</pre>
      </div>

      <!-- Advisor Review & Feedback Form -->
      <div class="card" style="padding:16px;">
        <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;">
          👨‍🏫 Advisor Evaluation & Decision
        </div>
        <div class="form-group mb-md">
          <label class="form-label" for="review-status">Review Decision</label>
          <select id="review-status" class="form-input">
            <option value="approved" ${sub.submission_status === 'approved' ? 'selected' : ''}>✓ Approve Submission</option>
            <option value="resubmission_requested" ${sub.submission_status === 'resubmission_requested' ? 'selected' : ''}>⚠️ Request Resubmission</option>
            <option value="submitted" ${sub.submission_status === 'submitted' ? 'selected' : ''}>Leave as Pending / Submitted</option>
          </select>
        </div>

        <div class="form-group mb-md">
          <label class="form-label" for="review-remarks">Faculty Remarks / Feedback to Student</label>
          <textarea id="review-remarks" class="form-input" rows="3" placeholder="Enter academic feedback or required revisions for the student...">${escapeHtml(sub.faculty_remarks || '')}</textarea>
        </div>

        ${sub.week_number === 8 || sub.week_number === 16 ? `
          <div class="form-group" style="margin-top:10px;padding:10px;background:var(--bg-tertiary);border-radius:var(--radius-sm);">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:700;">
              <input type="checkbox" id="review-gate-cleared" ${sub.faculty_gate_cleared ? 'checked' : ''}>
              <span>Clear ${sub.week_number === 8 ? 'Week 8 Midterm Gate (allows student to advance to Week 9+)' : 'Week 16 Final Viva Gate'}</span>
            </label>
          </div>
        ` : ''}

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
          <button class="btn btn-ghost" onclick="closeModal()">Cancel</button>
          <button class="btn btn-primary" id="save-review-btn" onclick="saveSubmissionReview('${sub.id}')">
            💾 Save Evaluation & Send Feedback
          </button>
        </div>
      </div>
    `;

    showModal(titleHtml, bodyHtml, '');
    const modalEl = document.querySelector('.modal');
    if (modalEl) modalEl.classList.add('modal-xl');
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.openReviewModal = openReviewModal;

async function saveSubmissionReview(submissionId) {
  const status = document.getElementById('review-status')?.value;
  const remarks = document.getElementById('review-remarks')?.value;
  const gateCleared = document.getElementById('review-gate-cleared')?.checked || false;
  const btn = document.getElementById('save-review-btn');
  if (btn) btn.disabled = true;

  try {
    const res = await api(`/api/admin/submissions/${submissionId}/review`, {
      method: 'PUT',
      body: { status, remarks, gateCleared }
    });
    closeModal();
    showToast(res.message || 'Submission reviewed successfully!', 'success');
    await loadSubmissions();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.saveSubmissionReview = saveSubmissionReview;

async function triggerAdminAudit(submissionId) {
  const btn = document.getElementById('btn-run-audit');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:13px;height:13px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Evaluating with Mistral AI...';
  }

  try {
    const res = await api(`/api/admin/submissions/${submissionId}/audit`, { method: 'POST' });
    showToast(res.message || 'Mistral AI audit completed!', 'success');
    await loadSubmissions();
    // Refresh the modal with the fresh audit data
    await openReviewModal(submissionId);
  } catch (err) {
    showToast(err.message || 'Failed to run AI audit', 'error');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '⚡ Run Mistral AI Audit Now';
    }
  }
}
window.triggerAdminAudit = triggerAdminAudit;

// ─── PROJECT SWITCH REQUESTS ────────────────────────────

async function loadSwitchRequests() {
  const container = document.getElementById('switch-requests-table-container');
  const countBadge = document.getElementById('switch-requests-count-badge');
  if (container) {
    container.innerHTML = `
      <div class="text-center" style="padding:40px 0;">
        <div class="spinner" style="margin:0 auto;"></div>
        <p class="text-muted mt-sm">Loading switch requests...</p>
      </div>
    `;
  }

  try {
    const data = await api('/api/admin/switch-requests');
    allSwitchRequests = data.requests || [];

    if (countBadge) {
      const pendingCount = allSwitchRequests.filter(r => r.status === 'pending').length;
      countBadge.textContent = `${pendingCount} pending / ${allSwitchRequests.length} total`;
    }

    // Also update sidebar badge
    const switchBadge = document.getElementById('switch-requests-badge');
    if (switchBadge) {
      const pendingCount = allSwitchRequests.filter(r => r.status === 'pending').length;
      if (pendingCount > 0) {
        switchBadge.textContent = pendingCount;
        switchBadge.style.display = 'inline-block';
      } else {
        switchBadge.style.display = 'none';
      }
    }

    renderSwitchRequestsTable();
  } catch (err) {
    if (container) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="icon">⚠️</div>
          <h3>Failed to load switch requests</h3>
          <p class="text-muted">${escapeHtml(err.message)}</p>
          <button class="btn btn-primary btn-sm mt-md" onclick="loadSwitchRequests()">Retry</button>
        </div>
      `;
    }
    showToast(err.message, 'error');
  }
}
window.loadSwitchRequests = loadSwitchRequests;

function filterSwitchRequestsTable() {
  renderSwitchRequestsTable();
}
window.filterSwitchRequestsTable = filterSwitchRequestsTable;

function renderSwitchRequestsTable() {
  const container = document.getElementById('switch-requests-table-container');
  if (!container) return;

  const search = (document.getElementById('switch-request-search')?.value || '').toLowerCase().trim();
  const statusFilter = document.getElementById('switch-request-status-filter')?.value || '';

  const filtered = allSwitchRequests.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false;
    if (search) {
      const matchStudent = (r.student_name || '').toLowerCase().includes(search) || (r.student_email || '').toLowerCase().includes(search);
      const matchCurrent = (r.current_project_title || '').toLowerCase().includes(search);
      const matchTarget = (r.target_project_title || '').toLowerCase().includes(search);
      const matchReason = (r.reason || '').toLowerCase().includes(search);
      if (!matchStudent && !matchCurrent && !matchTarget && !matchReason) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="icon">🔄</div>
        <h3>No switch requests found</h3>
        <p class="text-muted">
          ${statusFilter === 'pending' ? 'There are no pending switch requests awaiting review.' : 'No switch requests match your filter criteria.'}
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Student</th>
          <th>Current Project</th>
          <th>Requested Target Project</th>
          <th>Reason / Justification</th>
          <th>Status</th>
          <th>Submitted</th>
          <th style="text-align:right;">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${filtered.map(r => {
          let statusBadge = '';
          if (r.status === 'pending') {
            statusBadge = '<span class="badge badge-warning">⏳ Pending Review</span>';
          } else if (r.status === 'approved') {
            statusBadge = '<span class="badge badge-success">✓ Approved</span>';
          } else {
            statusBadge = '<span class="badge badge-danger">✕ Rejected</span>';
          }

          const targetClaimWarning = (r.status === 'pending' && r.target_is_claimed)
            ? '<div style="color:#ef4444;font-size:0.75rem;margin-top:4px;">⚠️ Target claimed by another student</div>'
            : '';

          return `
            <tr>
              <td>
                <div style="font-weight:600;color:var(--text-primary);">${escapeHtml(r.student_name)}</div>
                <div class="text-muted" style="font-size:0.8rem;">${escapeHtml(r.student_email)}</div>
              </td>
              <td>
                ${r.current_project_title ? `
                  <div style="font-weight:500;max-width:240px;line-height:1.3;">${escapeHtml(r.current_project_title)}</div>
                  <span class="badge badge-primary" style="font-size:0.68rem;margin-top:3px;">${escapeHtml(r.current_project_domain || 'General')}</span>
                ` : '<span class="text-muted">None (Unassigned)</span>'}
              </td>
              <td>
                <div style="font-weight:600;max-width:240px;line-height:1.3;color:var(--color-primary);">${escapeHtml(r.target_project_title)}</div>
                <span class="badge badge-primary" style="font-size:0.68rem;margin-top:3px;">${escapeHtml(r.target_project_domain || 'General')}</span>
                ${targetClaimWarning}
              </td>
              <td style="max-width:260px;">
                <div style="font-size:0.85rem;line-height:1.45;color:var(--text-secondary);font-style:italic;max-height:80px;overflow-y:auto;background:var(--bg-tertiary);padding:6px 10px;border-radius:4px;border-left:3px solid var(--border-color);">
                  "${escapeHtml(r.reason)}"
                </div>
                ${r.admin_notes ? `
                  <div style="font-size:0.78rem;color:var(--text-muted);margin-top:4px;">
                    <strong>Admin Note:</strong> ${escapeHtml(r.admin_notes)}
                  </div>
                ` : ''}
              </td>
              <td>
                ${statusBadge}
              </td>
              <td style="white-space:nowrap;font-size:0.82rem;color:var(--text-muted);">
                ${formatDate(r.created_at)}
              </td>
              <td style="text-align:right;white-space:nowrap;">
                ${r.status === 'pending' ? `
                  <button class="btn btn-success btn-sm" onclick="approveSwitchRequest('${r.id}')" style="margin-right:6px;" ${r.target_is_claimed ? 'disabled title="Target project is claimed"' : ''}>
                    ✓ Approve
                  </button>
                  <button class="btn btn-outline btn-sm text-danger" onclick="rejectSwitchRequest('${r.id}')">
                    ✕ Reject
                  </button>
                ` : `
                  <span class="text-muted" style="font-size:0.8rem;">
                    Resolved ${r.resolved_at ? formatDate(r.resolved_at) : ''}
                  </span>
                `}
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

function approveSwitchRequest(requestId) {
  const req = allSwitchRequests.find(r => r.id === requestId);
  const studentName = req ? req.student_name : 'Student';
  const targetTitle = req ? req.target_project_title : 'Selected Project';

  showConfirmModal({
    title: 'Approve FYP Switch Request',
    icon: '🔄',
    message: `Are you sure you want to approve switching ${studentName} to "${targetTitle}"? This will reassign the student to the new project, attach its 16-week milestone plan, and release their previous project back to the available pool.`,
    confirmText: 'Yes, Approve Switch',
    confirmClass: 'btn-success',
    onConfirm: async () => {
      try {
        const res = await api(`/api/admin/switch-requests/${requestId}/approve`, { method: 'POST' });
        showToast(res.message || 'Project switch approved successfully!', 'success');
        await loadSwitchRequests();
        await loadStats();
        if (!document.getElementById('section-projects').classList.contains('hidden')) {
          await loadProjects();
        }
        if (!document.getElementById('section-students').classList.contains('hidden')) {
          await loadStudents();
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
}
window.approveSwitchRequest = approveSwitchRequest;

function rejectSwitchRequest(requestId) {
  const req = allSwitchRequests.find(r => r.id === requestId);
  const studentName = req ? req.student_name : 'Student';
  const targetTitle = req ? req.target_project_title : 'Selected Project';

  const contentHtml = `
    <div style="margin-bottom:16px;">
      <p style="font-size:0.95rem;color:var(--text-secondary);margin-bottom:14px;">
        You are rejecting <strong>${escapeHtml(studentName)}</strong>'s request to switch to <strong>"${escapeHtml(targetTitle)}"</strong>.
      </p>
      <div class="form-group">
        <label class="form-label" for="reject-admin-notes">Reason for Rejection / Feedback to Student (Optional)</label>
        <textarea id="reject-admin-notes" class="form-input" rows="3" placeholder="Provide reason for rejection (e.g. prerequisite mismatch, semester deadline passed, project already reserved)..."></textarea>
      </div>
    </div>
  `;

  const actionsHtml = `
    <button class="btn btn-ghost" onclick="closeModal()">Cancel</button>
    <button class="btn btn-danger" id="btn-confirm-reject-switch">✕ Confirm Rejection</button>
  `;

  showModal('Reject FYP Switch Request', contentHtml, actionsHtml);

  const btn = document.getElementById('btn-confirm-reject-switch');
  if (btn) {
    btn.onclick = async () => {
      const adminNotes = document.getElementById('reject-admin-notes')?.value.trim();
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:12px;height:12px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Rejecting...';

      try {
        const res = await api(`/api/admin/switch-requests/${requestId}/reject`, {
          method: 'POST',
          body: { adminNotes }
        });
        closeModal();
        showToast(res.message || 'Switch request rejected.', 'info');
        await loadSwitchRequests();
        await loadStats();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = '✕ Confirm Rejection';
      }
    };
  }
}
window.rejectSwitchRequest = rejectSwitchRequest;

// ─── AI CHATBOT ─────────────────────────────────────────
let chatHistory = [];
let chatOpen = false;
let chatSending = false;

function toggleChatDrawer() {
  chatOpen = !chatOpen;
  const drawer = document.getElementById('ai-chat-drawer');
  const overlay = document.getElementById('ai-chat-overlay');
  const fab = document.getElementById('ai-chat-fab');
  const fabIcon = document.getElementById('ai-chat-fab-icon');

  if (chatOpen) {
    drawer.classList.add('open');
    overlay.classList.add('open');
    fab.style.transform = 'scale(0)';
    fab.style.opacity = '0';
    fab.style.pointerEvents = 'none';
    setTimeout(() => {
      const input = document.getElementById('ai-chat-input');
      if (input) input.focus();
    }, 400);
  } else {
    drawer.classList.remove('open');
    overlay.classList.remove('open');
    fab.style.transform = '';
    fab.style.opacity = '';
    fab.style.pointerEvents = '';
  }
}
window.toggleChatDrawer = toggleChatDrawer;

function handleChatKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    document.getElementById('ai-chat-form').dispatchEvent(new Event('submit', { cancelable: true }));
  }
}
window.handleChatKeydown = handleChatKeydown;

function autoResizeChatInput(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}
window.autoResizeChatInput = autoResizeChatInput;

function sendChatSuggestion(text) {
  const input = document.getElementById('ai-chat-input');
  if (input) {
    input.value = text;
    autoResizeChatInput(input);
  }
  // Remove welcome screen
  const welcome = document.querySelector('.ai-chat-welcome');
  if (welcome) welcome.remove();

  sendChatMessage(text);
}
window.sendChatSuggestion = sendChatSuggestion;

async function handleChatSubmit(e) {
  e.preventDefault();
  const input = document.getElementById('ai-chat-input');
  const text = (input?.value || '').trim();
  if (!text || chatSending) return;

  // Remove welcome screen
  const welcome = document.querySelector('.ai-chat-welcome');
  if (welcome) welcome.remove();

  input.value = '';
  autoResizeChatInput(input);
  sendChatMessage(text);
}
window.handleChatSubmit = handleChatSubmit;

async function sendChatMessage(text) {
  if (chatSending) return;
  chatSending = true;

  const messagesEl = document.getElementById('ai-chat-messages');
  const sendBtn = document.getElementById('ai-chat-send-btn');
  if (sendBtn) sendBtn.disabled = true;

  // Get admin initials
  const initials = currentUser?.fullName
    ? currentUser.fullName.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : 'AD';

  // Append user message
  const userMsgHtml = `
    <div class="ai-chat-msg user">
      <div class="ai-chat-msg-avatar">${initials}</div>
      <div class="ai-chat-msg-bubble">${escapeHtml(text)}</div>
    </div>
  `;
  messagesEl.insertAdjacentHTML('beforeend', userMsgHtml);
  chatHistory.push({ role: 'user', content: text });
  scrollChatToBottom();

  // Add typing indicator
  const typingId = 'chat-typing-' + Date.now();
  const typingHtml = `
    <div class="ai-chat-msg assistant" id="${typingId}">
      <div class="ai-chat-msg-avatar">🤖</div>
      <div class="ai-chat-msg-bubble">
        <div class="ai-chat-typing">
          <div class="ai-chat-typing-dot"></div>
          <div class="ai-chat-typing-dot"></div>
          <div class="ai-chat-typing-dot"></div>
        </div>
      </div>
    </div>
  `;
  messagesEl.insertAdjacentHTML('beforeend', typingHtml);
  scrollChatToBottom();

  try {
    const response = await api('/api/admin/chat', {
      method: 'POST',
      body: {
        message: text,
        history: chatHistory.slice(-10)
      }
    });

    // Remove typing indicator
    const typingEl = document.getElementById(typingId);
    if (typingEl) typingEl.remove();

    const reply = response.reply || 'No response received.';
    chatHistory.push({ role: 'assistant', content: reply });

    // Render assistant message with basic markdown
    const formattedReply = formatChatMarkdown(reply);
    const assistantHtml = `
      <div class="ai-chat-msg assistant">
        <div class="ai-chat-msg-avatar">🤖</div>
        <div class="ai-chat-msg-bubble">${formattedReply}</div>
      </div>
    `;
    messagesEl.insertAdjacentHTML('beforeend', assistantHtml);
    scrollChatToBottom();
  } catch (err) {
    // Remove typing indicator
    const typingEl = document.getElementById(typingId);
    if (typingEl) typingEl.remove();

    const errorHtml = `<div class="ai-chat-error">❌ ${escapeHtml(err.message || 'Failed to get response. Please try again.')}</div>`;
    messagesEl.insertAdjacentHTML('beforeend', errorHtml);
    scrollChatToBottom();
  } finally {
    chatSending = false;
    if (sendBtn) sendBtn.disabled = false;
    const input = document.getElementById('ai-chat-input');
    if (input) input.focus();
  }
}

function scrollChatToBottom() {
  const messagesEl = document.getElementById('ai-chat-messages');
  if (messagesEl) {
    requestAnimationFrame(() => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }
}

/**
 * Basic Markdown to HTML converter for chat messages
 */
function formatChatMarkdown(text) {
  if (!text) return '';
  let html = escapeHtml(text);

  // Headers (### to h3, ## to h2, # to h1)
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Italic
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Unordered list items
  html = html.replace(/^[-*]\s+(.+)$/gm, '<li>$1</li>');

  // Ordered list items
  html = html.replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>');

  // Wrap consecutive <li> items in <ul>
  html = html.replace(/((?:<li>.*?<\/li>\n?)+)/g, '<ul>$1</ul>');

  // Line breaks (double newline = paragraph break)
  html = html.replace(/\n\n/g, '<br><br>');
  html = html.replace(/\n/g, '<br>');

  // Clean up extra breaks around block elements
  html = html.replace(/<br>(<h[123]>)/g, '$1');
  html = html.replace(/(<\/h[123]>)<br>/g, '$1');
  html = html.replace(/<br>(<ul>)/g, '$1');
  html = html.replace(/(<\/ul>)<br>/g, '$1');

  return html;
}

// ─── ADMIN SETTINGS & AI CONFIGURATION ──────────────────

function initProfileForm() {
  // Loaded when section is opened
}

async function loadProfile() {
  await Promise.all([loadAdminAccountProfile(), loadAiSettings()]);
}
window.loadProfile = loadProfile;

async function loadAdminAccountProfile() {
  try {
    const res = await api('/api/admin/profile');
    if (res.admin) {
      const nameInput = document.getElementById('profile-name');
      const emailInput = document.getElementById('profile-email');
      if (nameInput) nameInput.value = res.admin.full_name || '';
      if (emailInput) emailInput.value = res.admin.email || '';
    }
  } catch (err) {
    console.error('Failed to load profile:', err);
  }
}

async function handleProfileUpdate(e) {
  e.preventDefault();
  const btn = document.getElementById('save-profile-btn');
  const fullName = document.getElementById('profile-name')?.value.trim();
  const email = document.getElementById('profile-email')?.value.trim();
  const newPassword = document.getElementById('profile-new-pass')?.value;
  const confirmPassword = document.getElementById('profile-confirm-pass')?.value;
  const currentPassword = document.getElementById('profile-current-pass')?.value;

  if (newPassword && newPassword !== confirmPassword) {
    showToast('New passwords do not match', 'error');
    return;
  }

  if (btn) btn.disabled = true;

  try {
    const res = await api('/api/admin/profile', {
      method: 'PUT',
      body: { fullName, email, currentPassword, newPassword }
    });
    showToast(res.message || 'Profile updated successfully!', 'success');
    const newPassInput = document.getElementById('profile-new-pass');
    const confirmPassInput = document.getElementById('profile-confirm-pass');
    const currPassInput = document.getElementById('profile-current-pass');
    if (newPassInput) newPassInput.value = '';
    if (confirmPassInput) confirmPassInput.value = '';
    if (currPassInput) currPassInput.value = '';

    // Update display in sidebar
    const nameDisplay = document.querySelector('.sidebar-user-name');
    if (nameDisplay && fullName) nameDisplay.textContent = fullName;
    const emailDisplay = document.querySelector('.sidebar-user-email');
    if (emailDisplay && email) emailDisplay.textContent = email;
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.handleProfileUpdate = handleProfileUpdate;

// ─── MISTRAL AI SETTINGS HANDLERS ───

let isApiKeyVisible = false;

function toggleApiKeyVisibility() {
  const input = document.getElementById('mistral-api-key');
  const btn = document.getElementById('toggle-key-btn');
  if (!input) return;
  isApiKeyVisible = !isApiKeyVisible;
  input.type = isApiKeyVisible ? 'text' : 'password';
  if (btn) btn.textContent = isApiKeyVisible ? '🙈' : '👁️';
}
window.toggleApiKeyVisibility = toggleApiKeyVisibility;

async function loadAiSettings() {
  const badge = document.getElementById('ai-status-badge');
  const keyInput = document.getElementById('mistral-api-key');
  const modelSelect = document.getElementById('mistral-model');

  try {
    const res = await api('/api/admin/ai-settings');
    if (keyInput && res.apiKey) {
      keyInput.value = res.apiKey;
    }
    if (modelSelect && res.model) {
      modelSelect.value = res.model;
    }

    if (badge) {
      if (res.hasKey) {
        badge.className = 'badge badge-info';
        badge.textContent = 'Configured';
      } else {
        badge.className = 'badge badge-warning';
        badge.textContent = 'Key Missing';
      }
    }
  } catch (err) {
    console.error('Failed to load AI settings:', err);
    if (badge) {
      badge.className = 'badge badge-danger';
      badge.textContent = 'Error Loading';
    }
  }
}
window.loadAiSettings = loadAiSettings;

async function handleAiSettingsUpdate(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-save-ai');
  const apiKey = document.getElementById('mistral-api-key')?.value.trim();
  const model = document.getElementById('mistral-model')?.value;

  if (!apiKey) {
    showToast('Please enter a valid Mistral API key', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Saving...';
  }

  try {
    const res = await api('/api/admin/ai-settings', {
      method: 'PUT',
      body: { apiKey, model }
    });
    showToast(res.message || 'Mistral AI settings saved successfully!', 'success');

    // Automatically verify connection in real time
    await testAiConnection(true);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '💾 Save AI Settings';
    }
  }
}
window.handleAiSettingsUpdate = handleAiSettingsUpdate;

async function testAiConnection(isSilent = false) {
  const btn = document.getElementById('btn-test-ai');
  const badge = document.getElementById('ai-status-badge');
  const resultBox = document.getElementById('ai-test-result-box');
  const resultContent = document.getElementById('ai-test-result-content');
  const apiKey = document.getElementById('mistral-api-key')?.value.trim();
  const model = document.getElementById('mistral-model')?.value;

  if (!apiKey) {
    showToast('Please enter an API key to test', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:12px;height:12px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Testing Connection...';
  }

  if (badge) {
    badge.className = 'badge badge-muted';
    badge.textContent = 'Testing...';
  }

  try {
    const res = await api('/api/admin/ai-settings/test', {
      method: 'POST',
      body: { apiKey, model }
    });

    if (resultBox && resultContent) {
      resultBox.classList.remove('hidden');
      if (res.success) {
        resultBox.style.background = 'rgba(16, 185, 129, 0.08)';
        resultBox.style.borderColor = 'rgba(16, 185, 129, 0.4)';
        resultBox.style.color = 'var(--text-primary)';
        resultContent.innerHTML = `
          <div style="display:flex; align-items:center; gap:8px; font-weight:600; color:#10b981; margin-bottom:4px;">
            <span>✓</span> Connection Established
          </div>
          <div style="display:grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size:0.8rem; margin-top:6px;">
            <span class="text-secondary">Engine Model:</span> <span><code>${escapeHtml(res.model)}</code></span>
            <span class="text-secondary">Latency:</span> <span>${res.latencyMs} ms</span>
            <span class="text-secondary">Test Response:</span> <span><em>"${escapeHtml(res.reply)}"</em></span>
          </div>
        `;
        if (badge) {
          badge.className = 'badge badge-success';
          badge.textContent = `Connected (${res.latencyMs}ms)`;
        }
        if (!isSilent) showToast('Mistral AI connection verified successfully!', 'success');
      } else {
        resultBox.style.background = 'rgba(239, 68, 68, 0.08)';
        resultBox.style.borderColor = 'rgba(239, 68, 68, 0.4)';
        resultBox.style.color = 'var(--text-primary)';
        resultContent.innerHTML = `
          <div style="display:flex; align-items:center; gap:8px; font-weight:600; color:#ef4444; margin-bottom:4px;">
            <span>✕</span> Connection Failed
          </div>
          <div style="font-size:0.8rem; margin-top:4px;">
            <strong>Error:</strong> ${escapeHtml(res.error || 'Unable to communicate with Mistral AI')}<br>
            ${res.statusCode ? `<span class="text-secondary">HTTP Status: ${res.statusCode}</span><br>` : ''}
            <span class="text-secondary" style="display:block; margin-top:6px;">
              💡 <strong>Tip:</strong> If you see "Rate limit exceeded", switch your Model Engine to <strong>"Open Mistral NeMo"</strong> or verify your API quota at <a href="https://console.mistral.ai" target="_blank" rel="noopener" style="text-decoration:underline; color:inherit;">console.mistral.ai</a>.
            </span>
          </div>
        `;
        if (badge) {
          badge.className = 'badge badge-danger';
          badge.textContent = 'Connection Failed';
        }
        if (!isSilent) showToast(res.error || 'Mistral connection test failed', 'error');
      }
    }
  } catch (err) {
    if (badge) {
      badge.className = 'badge badge-danger';
      badge.textContent = 'Network Error';
    }
    if (resultBox && resultContent) {
      resultBox.classList.remove('hidden');
      resultBox.style.background = 'rgba(239, 68, 68, 0.08)';
      resultBox.style.borderColor = 'rgba(239, 68, 68, 0.4)';
      resultContent.innerHTML = `<div style="color:#ef4444; font-weight:600;">✕ Network/API Error</div><div style="font-size:0.8rem; margin-top:4px;">${escapeHtml(err.message)}</div>`;
    }
    if (!isSilent) showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '⚡ Test Connection';
    }
  }
}
window.testAiConnection = testAiConnection;

