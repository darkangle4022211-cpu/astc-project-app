/**
 * Student Dashboard — Simplified FYP Project Selection & 16-Week Plan Viewer
 */
let currentUser = null;
let dashboardData = null;
let allProjects = [];

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await checkAuth('student');
  if (!currentUser) return;

  setupSidebar(currentUser, 'overview');
  document.getElementById('student-name').textContent = currentUser.fullName.split(' ')[0];

  await loadDashboard();
  document.getElementById('loading').classList.add('hidden');

  // If student already has a project, show overview; otherwise open browse
  if (dashboardData && dashboardData.project) {
    showSection('overview');
  } else {
    showSection('browse');
  }

  // Setup search & filter
  const searchInput = document.getElementById('project-search');
  if (searchInput) searchInput.addEventListener('input', debounce(filterAndRenderProjects, 250));

  const domainFilter = document.getElementById('project-domain-filter');
  if (domainFilter) domainFilter.addEventListener('change', filterAndRenderProjects);
});

function showSection(name) {
  const hasProject = !!(dashboardData && dashboardData.project);

  // Once student has selected a project, they cannot see or choose any other project
  if (hasProject && name === 'browse') {
    name = 'overview';
  }

  ['overview', 'submissions', 'browse'].forEach(s => {
    const el = document.getElementById(`section-${s}`);
    if (el) el.classList.add('hidden');
  });

  const target = document.getElementById(`section-${name}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.sidebar-link').forEach(link => {
    link.classList.toggle('active', link.dataset.section === name);
  });

  if (name === 'overview') renderOverview();
  if (name === 'submissions') renderSubmissions();
  if (name === 'browse' && !hasProject) loadProjects();
}
window.showSection = showSection;

async function loadDashboard() {
  try {
    dashboardData = await api('/api/student/dashboard');
    renderOverview();
    renderSubmissions();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderOverview() {
  const container = document.getElementById('overview-content');
  if (!container) return;

  const project = dashboardData && dashboardData.project;
  const browseNav = document.getElementById('nav-browse');

  if (!project) {
    // Student has not taken a project yet — show Browse tab in sidebar
    if (browseNav) {
      browseNav.style.display = '';
      browseNav.innerHTML = '🔍 Browse & Choose Project <span class="badge badge-warning" style="margin-left:auto;">Action Needed</span>';
    }

    container.innerHTML = `
      <div class="card text-center" style="padding: 48px 24px; max-width: 680px; margin: 24px auto;">
        <div style="font-size: 3.5rem; margin-bottom: 16px;">📂</div>
        <h2 style="margin-bottom: 10px;">You Haven't Selected an FYP Project Yet</h2>
        <p class="text-secondary" style="font-size: 1rem; line-height: 1.6; margin-bottom: 24px;">
          Browse the available Final Year Projects posted by the administration, inspect the complete 16-week milestone roadmap for each topic, and select the project you want to take.
        </p>
        <button class="btn btn-primary btn-lg" onclick="showSection('browse')">
          🔍 Browse Available Projects & Roadmaps
        </button>
      </div>
    `;
    return;
  }

  // Student HAS selected a project — completely hide Browse tab from sidebar
  if (browseNav) {
    browseNav.style.display = 'none';
  }

  const milestones = project.milestones || [];

  const currentWeek = (dashboardData && dashboardData.currentWeek) || 1;
  const pendingSwitch = dashboardData && dashboardData.pendingSwitchRequest;

  const pendingSwitchHtml = pendingSwitch ? `
    <!-- Pending Project Switch Request Alert Banner -->
    <div class="card mb-lg" style="background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.35); border-left: 5px solid #f59e0b; padding: 18px 20px;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 14px;">
        <div>
          <div style="font-weight: 700; color: #f59e0b; display: flex; align-items: center; gap: 8px; font-size: 1.05rem;">
            <span>⏳</span> Project Switch Request Pending
          </div>
          <div style="margin-top: 8px; font-size: 0.92rem; color: var(--text-primary);">
            Requested Target Project: <strong>${escapeHtml(pendingSwitch.target_title)}</strong>
            <span class="badge badge-primary" style="font-size:0.7rem;margin-left:6px;">${escapeHtml(pendingSwitch.target_domain || 'General')}</span>
          </div>
          <div class="text-secondary" style="font-size: 0.86rem; margin-top: 6px; font-style: italic;">
            Reason: "${escapeHtml(pendingSwitch.reason)}"
          </div>
          <div class="text-muted" style="font-size: 0.78rem; margin-top: 6px;">
            Submitted on ${formatDate(pendingSwitch.created_at)} — The academic administration will review and decide on your transfer request.
          </div>
        </div>
        <button class="btn btn-outline btn-sm text-danger" onclick="cancelPendingSwitchRequest()" style="align-self: center;">
          ✕ Cancel Switch Request
        </button>
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    ${pendingSwitchHtml}

    <!-- Assigned Project Banner & Details -->
    <div class="card mb-lg" style="border-left: 5px solid #10b981;">
      <div class="card-header" style="flex-wrap:wrap;gap:12px;">
        <div>
          <span class="badge badge-success" style="font-size:0.8rem;padding:4px 10px;">✓ Assigned Final Year Project</span>
          <h2 style="margin-top:8px;font-size:1.4rem;color:var(--text-primary);">${escapeHtml(project.title)}</h2>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span class="badge badge-primary" style="font-size:0.85rem;padding:6px 12px;">${escapeHtml(project.domain)}</span>
          ${!pendingSwitch ? `
            <button class="btn btn-outline btn-sm" onclick="openSwitchRequestModal()" title="Request to switch to a different FYP project" style="display:flex;align-items:center;gap:6px;">
              🔄 Request Switch
            </button>
          ` : `
            <span class="badge badge-warning" style="font-size:0.78rem;padding:4px 8px;">Switch Pending</span>
          `}
        </div>
      </div>

      <div style="margin-top:14px;">
        <h4 style="font-size:0.9rem;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin-bottom:6px;">Project Scope & Description</h4>
        <p style="font-size:0.95rem;line-height:1.65;color:var(--text-secondary);white-space:pre-line;">
          ${project.description ? escapeHtml(project.description) : '<span class="text-muted">No description provided.</span>'}
        </p>
      </div>

      <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <span class="text-muted" style="font-size:0.85rem;">
          Claimed Date: <strong>${project.claimed_at ? formatDate(project.claimed_at) : 'Active'}</strong>
        </span>
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
          <span class="badge badge-outline" style="font-size:0.82rem;">
            📅 16-Week Schedule Attached (${milestones.length} of 16 weeks configured)
          </span>
          ${!pendingSwitch ? `
            <a href="javascript:void(0)" onclick="openSwitchRequestModal()" style="font-size:0.82rem;color:var(--text-secondary);text-decoration:underline;">
              Need to change project? Request switch →
            </a>
          ` : ''}
        </div>
      </div>
    </div>

    <!-- Active Milestone & Submit Report Quick Action Banner -->
    <div class="card mb-lg" style="background:var(--bg-tertiary);border-left:5px solid #ea580c;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
      <div>
        <div style="font-weight:700;font-size:1.05rem;color:var(--text-primary);display:flex;align-items:center;gap:8px;">
          <span>📝</span> Weekly Progress Reporting — Active Milestone: Week ${currentWeek} of 16
        </div>
        <div class="text-secondary" style="font-size:0.88rem;margin-top:4px;">
          Submit your sequential weekly progress reports and code verification directly to your academic advisor.
        </div>
      </div>
      <button class="btn btn-primary" onclick="showSection('submissions')">
        Submit Week ${currentWeek} Report →
      </button>
    </div>

    <!-- 16-Week Work Plan Section -->
    <div class="card">
      <div class="card-header" style="flex-wrap:wrap;gap:10px;">
        <div>
          <h3 style="margin:0;display:flex;align-items:center;gap:8px;">
            <span>📋</span> 16-Week Project Implementation Plan
          </h3>
          <p class="subtitle" style="margin-top:4px;">
            Follow this sequential roadmap to complete all deliverables and prepare for Midterm and Final defenses
          </p>
        </div>
        <button class="btn btn-outline btn-sm" onclick="showSection('submissions')">
          View Submissions & Feedback →
        </button>
      </div>

      <div class="roadmap-timeline" style="max-height:none;overflow-y:visible;">
        ${renderRoadmapItems(milestones)}
      </div>
    </div>
  `;
}

function renderRoadmapItems(milestones) {
  if (!milestones || milestones.length === 0) {
    return `
      <div class="text-muted text-center" style="padding:28px 0;">
        <div style="font-size:2rem;margin-bottom:8px;">🗓️</div>
        <p>16-week milestone details have not been posted for this project yet.</p>
      </div>
    `;
  }

  const milestoneMap = {};
  milestones.forEach(m => {
    milestoneMap[m.week_number] = m.expected_tasks;
  });

  const submissionMap = {};
  if (dashboardData && Array.isArray(dashboardData.submissions)) {
    dashboardData.submissions.forEach(sub => {
      submissionMap[sub.week_number] = sub;
    });
  }

  const currentWeek = (dashboardData && dashboardData.currentWeek) || 1;

  const weeksHtml = [];
  for (let w = 1; w <= 16; w++) {
    const tasks = milestoneMap[w] || '';
    const isMidterm = w === 8;
    const isFinal = w === 16;
    const sub = submissionMap[w];
    const isCurrent = w === currentWeek && !sub;

    let gateBadge = '';
    let itemClass = 'roadmap-week-item';
    if (isMidterm) {
      gateBadge = '<span class="badge badge-warning" style="font-size:0.7rem;margin-top:4px;display:block;">🏛️ Midterm Gate</span>';
      itemClass += ' highlight-gate';
    } else if (isFinal) {
      gateBadge = '<span class="badge badge-success" style="font-size:0.7rem;margin-top:4px;display:block;">🎓 Final Viva</span>';
      itemClass += ' highlight-gate';
    }

    let statusHtml = '';
    if (sub) {
      let statusColor = 'badge-primary';
      if (sub.submission_status === 'approved') statusColor = 'badge-success';
      else if (sub.submission_status === 'resubmission_requested') statusColor = 'badge-danger';

      statusHtml = `
        <div style="margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge ${statusColor}" style="font-size:0.75rem;">✓ Submitted (${sub.submission_status})</span>
          ${sub.faculty_remarks ? `<span class="text-secondary" style="font-size:0.8rem;">Advisor: "${escapeHtml(sub.faculty_remarks)}"</span>` : ''}
        </div>
      `;
    } else if (isCurrent) {
      statusHtml = `
        <div style="margin-top:8px;">
          <button class="btn btn-primary btn-sm" onclick="showSection('submissions')">
            📝 Submit Week ${w} Report
          </button>
        </div>
      `;
    }

    weeksHtml.push(`
      <div class="${itemClass}">
        <div class="week-badge-col">
          <div class="week-badge">Week ${w}</div>
          ${gateBadge}
        </div>
        <div class="week-content-col">
          <div class="week-task-text">
            ${tasks ? escapeHtml(tasks) : '<span class="text-muted" style="font-style:italic;">No specific milestone tasks listed for this week.</span>'}
          </div>
          ${statusHtml}
        </div>
      </div>
    `);
  }

  return weeksHtml.join('');
}

async function loadProjects() {
  if (dashboardData && dashboardData.project) {
    showSection('overview');
    return;
  }

  try {
    const data = await api('/api/student/projects');
    if (data.alreadyClaimed) {
      allProjects = [];
      showSection('overview');
      return;
    }

    allProjects = data.projects || [];

    // Populate domains
    const domainFilter = document.getElementById('project-domain-filter');
    if (domainFilter && domainFilter.options.length <= 1 && data.domains) {
      data.domains.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = d;
        domainFilter.appendChild(opt);
      });
    }

    filterAndRenderProjects();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function filterAndRenderProjects() {
  const container = document.getElementById('project-list');
  const countBadge = document.getElementById('projects-count-badge');
  if (!container) return;

  // Once student has selected a project, do not render other projects
  if (dashboardData && dashboardData.project) {
    container.innerHTML = `
      <div class="card text-center" style="grid-column:1/-1;padding:48px 24px;max-width:640px;margin:24px auto;">
        <div style="font-size:3rem;margin-bottom:12px;">🔒</div>
        <h3>Project Already Selected</h3>
        <p class="text-secondary" style="margin-top:8px;line-height:1.6;">
          You have already selected <strong>"${escapeHtml(dashboardData.project.title)}"</strong>.<br>
          You cannot view or choose any other project.
        </p>
        <button class="btn btn-primary mt-md" onclick="showSection('overview')">
          View My Project & 16-Week Plan →
        </button>
      </div>
    `;
    if (countBadge) countBadge.textContent = 'Project Locked';
    return;
  }

  const search = (document.getElementById('project-search')?.value || '').toLowerCase().trim();
  const domain = document.getElementById('project-domain-filter')?.value || '';

  const filtered = allProjects.filter(p => {
    if (domain && p.domain !== domain) return false;
    if (search) {
      const matchTitle = (p.title || '').toLowerCase().includes(search);
      const matchDesc = (p.description || '').toLowerCase().includes(search);
      const matchDomain = (p.domain || '').toLowerCase().includes(search);
      if (!matchTitle && !matchDesc && !matchDomain) return false;
    }
    return true;
  });

  if (countBadge) {
    countBadge.textContent = `${filtered.length} Available`;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;padding:48px 16px;">
        <div class="icon">📦</div>
        <h3>No projects match your filter</h3>
        <p class="text-muted">Try clearing the search query or domain filter.</p>
      </div>
    `;
    return;
  }

  const hasClaimedProject = !!(dashboardData && dashboardData.project);

  container.innerHTML = filtered.map(p => {
    const milestoneCount = (p.milestones || []).length;
    return `
      <div class="card clickable-project-card" onclick="openProjectDetailsModal('${p.id}')">
        <div class="card-header">
          <span class="card-title" style="font-size:1.05rem;line-height:1.4;">${escapeHtml(p.title)}</span>
          <span class="badge badge-primary">${escapeHtml(p.domain)}</span>
        </div>
        <p style="font-size:0.88rem;color:var(--text-secondary);margin:12px 0 16px 0;line-height:1.5;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">
          ${p.description ? escapeHtml(p.description) : 'Click to view details and 16-week project plan.'}
        </p>
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;border-top:1px solid var(--border-subtle);margin-top:auto;">
          <span class="badge badge-outline" style="font-size:0.78rem;">
            📅 ${milestoneCount > 0 ? `${milestoneCount} Weeks Planned` : '16-Week Roadmap'}
          </span>
          <button class="btn btn-primary btn-sm" onclick="event.stopPropagation(); openProjectDetailsModal('${p.id}')">
            ${hasClaimedProject ? 'View Details & Plan' : 'View Plan & Take Project →'}
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function formatProjectScope(desc) {
  if (!desc) return '<span class="text-muted">No description provided.</span>';
  let html = escapeHtml(desc);
  html = html.replace(/\*\*([^*]+)\*\*:/g, '<div style="margin-top:10px;margin-bottom:3px;"><strong style="color:var(--text-primary);font-size:0.9rem;text-transform:uppercase;letter-spacing:0.04em;">$1:</strong></div>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return html;
}

/**
 * Open the 16-Week Plan & Project Confirmation Pop-up
 */
function openProjectDetailsModal(projectId) {
  const project = allProjects.find(p => p.id === projectId);
  if (!project) return;

  const milestones = project.milestones || [];
  const hasClaimedProject = !!(dashboardData && dashboardData.project);

  const titleHtml = `
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
      <span style="font-size:1.3rem;">🎓</span>
      <span style="font-weight:700;font-size:1.1rem;">${escapeHtml(project.title)}</span>
      <span class="badge badge-primary" style="font-size:0.75rem;">${escapeHtml(project.domain)}</span>
    </div>
  `;

  const bodyHtml = `
    <!-- Project Scope & Architecture Details -->
    <div class="card mb-md" style="background:var(--bg-tertiary);padding:16px 18px;border-radius:var(--radius-md);max-height:260px;overflow-y:auto;">
      <div style="font-weight:700;font-size:0.8rem;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin-bottom:8px;display:flex;align-items:center;gap:6px;">
        <span>🔍</span> Project Specifications & Architecture
      </div>
      <div style="font-size:0.92rem;line-height:1.65;color:var(--text-secondary);white-space:pre-line;">
        ${formatProjectScope(project.description)}
      </div>
    </div>

    <!-- 16-Week Implementation Roadmap -->
    <div style="margin-top:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:10px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-weight:700;font-size:1rem;color:var(--text-primary);display:flex;align-items:center;gap:6px;">
            <span>📋</span> Complete 16-Week Implementation Plan
          </span>
          <span class="badge-ai-pulse" title="Roadmap broken down and explained by Mistral AI">
            🤖 Explained by Mistral AI
          </span>
        </div>
        <button class="btn-outline-ai" id="btn-explain-mistral" onclick="triggerMistralExplanation('${project.id}')">
          ✨ Explain / Refresh with Mistral AI
        </button>
      </div>

      <div id="modal-roadmap-container" class="roadmap-timeline">
        ${renderRoadmapItems(milestones)}
      </div>
    </div>

    <!-- Confirmation Area -->
    ${!hasClaimedProject ? `
      <div class="take-project-prompt-box">
        <div>
          <div class="prompt-question">Are you sure you want to take this project?</div>
          <div class="prompt-subtext">
            Taking this project will officially allocate it to your student profile for the 16-week semester.
          </div>
        </div>
        <button class="btn btn-success btn-lg" onclick="executeTakeProject('${project.id}', '${escapeHtml(project.title)}')">
          ✓ Yes, Take This Project
        </button>
      </div>
    ` : `
      <div class="alert alert-info mt-md">
        You have already selected project: <strong>"${escapeHtml(dashboardData.project.title)}"</strong>.
      </div>
    `}
  `;

  const footerHtml = `
    <button class="btn btn-ghost" onclick="closeModal()">Close</button>
  `;

  showModal(titleHtml, bodyHtml, footerHtml);

  // Apply expanded width to modal for comfortable viewing
  const modalEl = document.querySelector('.modal');
  if (modalEl) modalEl.classList.add('modal-xl');
}
window.openProjectDetailsModal = openProjectDetailsModal;

/**
 * Trigger Mistral AI to explain and generate a 16-week plan
 */
async function triggerMistralExplanation(projectId) {
  const btn = document.getElementById('btn-explain-mistral');
  const container = document.getElementById('modal-roadmap-container');
  if (!btn || !container) return;

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:14px;height:14px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Mistral AI is thinking...';

  container.innerHTML = `
    <div class="ai-generating-box">
      <div class="spinner-ai"></div>
      <div style="font-weight:700;color:var(--text-primary);font-size:0.95rem;">
        Mistral AI is analyzing the project scope and generating the 16-week milestone roadmap...
      </div>
      <div class="text-muted" style="font-size:0.82rem;max-width:540px;">
        Converting the 4-month plan into concrete weekly deliverables, aligning tech stack requirements, Midterm evaluation (Week 8), and Final Viva defense (Week 16).
      </div>
    </div>
  `;

  try {
    const res = await api(`/api/student/projects/${projectId}/explain-plan`, { method: 'POST' });

    // Update local project milestones
    const project = allProjects.find(p => p.id === projectId);
    if (project) {
      project.milestones = res.weeks;
    }

    container.innerHTML = renderRoadmapItems(res.weeks);
    showToast('16-Week Plan successfully explained and generated by Mistral AI!', 'success');
  } catch (err) {
    showToast(err.message || 'Mistral AI generation failed. Restoring previous plan.', 'error');
    const project = allProjects.find(p => p.id === projectId);
    container.innerHTML = renderRoadmapItems(project ? project.milestones : []);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '✨ Explain / Refresh with Mistral AI';
  }
}
window.triggerMistralExplanation = triggerMistralExplanation;

/**
 * Execute taking the project when student clicks "Yes, Take This Project"
 */
async function executeTakeProject(projectId, projectTitle) {
  try {
    const res = await api(`/api/student/projects/${projectId}/claim`, { method: 'POST' });
    closeModal();
    showToast(res.message || `Project "${projectTitle}" taken successfully!`, 'success');

    // Reload dashboard to load the assigned project and plan
    await loadDashboard();
    showSection('overview');
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.executeTakeProject = executeTakeProject;

// ─── WEEKLY REPORT SUBMISSION & HISTORY ─────────────────

function renderSubmissions() {
  const container = document.getElementById('submissions-content');
  if (!container) return;

  const project = dashboardData && dashboardData.project;
  if (!project) {
    container.innerHTML = `
      <div class="card text-center" style="padding: 48px 24px; max-width: 640px; margin: 24px auto;">
        <div style="font-size: 3rem; margin-bottom: 12px;">📁</div>
        <h3>No Project Selected</h3>
        <p class="text-secondary" style="margin-top:8px;">You must select an FYP project before submitting weekly progress reports.</p>
        <button class="btn btn-primary mt-md" onclick="showSection('browse')">Browse Available Projects</button>
      </div>
    `;
    return;
  }

  const submissions = (dashboardData && dashboardData.submissions) || [];
  const currentWeek = dashboardData.currentWeek || 1;
  const milestones = project.milestones || [];
  const milestoneMap = {};
  milestones.forEach(m => { milestoneMap[m.week_number] = m.expected_tasks; });

  const activeTasks = milestoneMap[currentWeek] || 'Continuous development and verification according to your 16-week project roadmap.';

  // Build submission history rows
  let historyRowsHtml = '';
  if (submissions.length === 0) {
    historyRowsHtml = `
      <tr>
        <td colspan="5" class="text-center text-muted" style="padding:28px;">No weekly reports submitted yet. Submit Week 1 to start your academic audit trail.</td>
      </tr>
    `;
  } else {
    historyRowsHtml = submissions.map(sub => {
      let statusBadge = '<span class="badge badge-primary">Submitted</span>';
      if (sub.submission_status === 'approved') statusBadge = '<span class="badge badge-success">✓ Approved</span>';
      else if (sub.submission_status === 'resubmission_requested') statusBadge = '<span class="badge badge-danger">⚠️ Resubmission Needed</span>';

      return `
        <tr>
          <td>
            <strong>Week ${sub.week_number}</strong>
            ${sub.week_number === 8 ? '<span class="badge badge-warning" style="font-size:0.7rem;display:block;margin-top:2px;">Midterm</span>' : ''}
            ${sub.week_number === 16 ? '<span class="badge badge-success" style="font-size:0.7rem;display:block;margin-top:2px;">Final Viva</span>' : ''}
          </td>
          <td>${sub.submitted_at ? formatDate(sub.submitted_at) : 'Recent'}</td>
          <td>${statusBadge}</td>
          <td>
            <div style="font-size:0.85rem;color:var(--text-secondary);max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${sub.faculty_remarks ? escapeHtml(sub.faculty_remarks) : '<span class="text-muted">Awaiting advisor feedback</span>'}
            </div>
          </td>
          <td>
            <button class="btn btn-ghost btn-sm" onclick="viewSubmissionReport('${sub.id}')">View Report</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  container.innerHTML = `
    <!-- Current Week Deliverable & Submission Form -->
    <div class="card mb-lg" style="border-top: 4px solid #ea580c;">
      <div class="card-header" style="flex-wrap:wrap;gap:10px;">
        <div>
          <span class="badge badge-primary" style="font-size:0.8rem;">Current Active Milestone: Week ${currentWeek} of 16</span>
          <h2 style="margin-top:6px;font-size:1.3rem;">Submit Week ${currentWeek} Progress Report</h2>
        </div>
        <div>
          <span class="badge badge-outline">Project: ${escapeHtml(project.title)}</span>
        </div>
      </div>

      <!-- Expected tasks for current week -->
      <div class="alert alert-info mt-md mb-md" style="background:var(--bg-tertiary);border-color:var(--border-subtle);color:var(--text-primary);">
        <div style="font-weight:700;font-size:0.82rem;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-muted);margin-bottom:4px;">
          🎯 Expected Deliverables for Week ${currentWeek}:
        </div>
        <div style="font-size:0.92rem;line-height:1.55;">
          ${escapeHtml(activeTasks)}
        </div>
      </div>

      <form id="weekly-submission-form" onsubmit="handleWeeklySubmit(event)" style="margin-top:16px;">
        <input type="hidden" name="weekNumber" value="${currentWeek}">

        <div class="form-group mb-md">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <label class="form-label" style="margin:0;font-weight:700;">Progress Report Content (Markdown)</label>
            <button type="button" class="btn btn-ghost btn-sm" onclick="insertReportTemplate()">📋 Insert Template</button>
          </div>
          <textarea id="report-markdown-content" name="markdownContent" class="form-input" rows="8" placeholder="Type or paste your weekly progress report in Markdown format...
### 1. Work Completed
- Implemented core features...

### 2. Verified Deliverables
- Unit tests pass, code reviewed...

### 3. Next Week Objectives
- Integrate with API..." required style="font-family:monospace;font-size:0.88rem;line-height:1.5;"></textarea>
        </div>

        <div class="form-group mb-md">
          <label class="form-label" style="font-weight:700;">Or Upload Markdown File (.md)</label>
          <input type="file" id="report-file-input" name="report" class="form-input" accept=".md,.markdown" onchange="handleReportFileSelect(this)">
          <div class="text-muted" style="font-size:0.78rem;margin-top:4px;">Max file size: 5MB. Must be a .md or .markdown file.</div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;padding-top:14px;border-top:1px solid var(--border-subtle);">
          <button type="submit" id="submit-report-btn" class="btn btn-primary btn-lg">
            🚀 Submit Week ${currentWeek} Report to Admin
          </button>
        </div>
      </form>
    </div>

    <!-- Submission History Card -->
    <div class="card">
      <div class="card-header">
        <h3 style="margin:0;font-size:1.1rem;display:flex;align-items:center;gap:8px;">
          <span>📜</span> Submission History & Faculty Feedback
        </h3>
      </div>
      <div class="table-responsive" style="margin-top:12px;">
        <table class="table">
          <thead>
            <tr>
              <th>Week</th>
              <th>Date Submitted</th>
              <th>Status</th>
              <th>Faculty Remarks</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${historyRowsHtml}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
window.renderSubmissions = renderSubmissions;

function insertReportTemplate() {
  const textarea = document.getElementById('report-markdown-content');
  if (!textarea) return;
  textarea.value = `## Weekly Progress Report

### 1. Work Completed This Week
- Implemented core module deliverables according to the 16-week plan.
- Added comprehensive unit tests and automated verification scripts.

### 2. Evidence & Technical Verification
- Validated endpoints and user workflows.
- Repository commits and pull requests submitted for review.

### 3. Challenges & Technical Solutions
- Resolved integration blockers and optimized data structures.

### 4. Next Week Plan
- Proceed with subsequent milestone objectives outlined in the roadmap.`;
  showToast('Template inserted into editor', 'info');
}
window.insertReportTemplate = insertReportTemplate;

function handleReportFileSelect(input) {
  if (input.files && input.files[0]) {
    const file = input.files[0];
    const reader = new FileReader();
    reader.onload = function(e) {
      const textarea = document.getElementById('report-markdown-content');
      if (textarea && !textarea.value.trim()) {
        textarea.value = e.target.result;
      }
    };
    reader.readAsText(file);
    showToast(`Loaded "${file.name}" into editor`, 'info');
  }
}
window.handleReportFileSelect = handleReportFileSelect;

async function handleWeeklySubmit(e) {
  e.preventDefault();
  const form = document.getElementById('weekly-submission-form');
  const btn = document.getElementById('submit-report-btn');
  if (!form || !btn) return;

  const formData = new FormData(form);
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:14px;height:14px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Submitting report...';

  try {
    const res = await fetch('/api/student/submit', {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Submission failed');

    showToast(data.message || 'Weekly report submitted successfully to admin!', 'success');
    if (data.congratulatory) {
      showModal(
        escapeHtml(data.congratulatory.title),
        `<div style="text-align:center;padding:16px 8px;">
          <div style="font-size:3rem;margin-bottom:12px;">🎉</div>
          <p style="font-size:1.05rem;line-height:1.6;">${escapeHtml(data.congratulatory.message)}</p>
        </div>`,
        '<button class="btn btn-primary" onclick="closeModal()">Awesome!</button>'
      );
    }

    await loadDashboard();
    renderSubmissions();
    renderOverview();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '🚀 Submit Report to Admin';
  }
}
window.handleWeeklySubmit = handleWeeklySubmit;

async function viewSubmissionReport(submissionId) {
  try {
    const data = await api(`/api/student/submissions/${submissionId}`);
    const sub = data.submission;
    if (!sub) return;

    const titleHtml = `<h3>Week ${sub.week_number} Progress Report</h3>`;
    const bodyHtml = `
      <div class="mb-md">
        <div style="display:flex;gap:10px;margin-bottom:12px;align-items:center;flex-wrap:wrap;">
          <span class="badge ${sub.submission_status === 'approved' ? 'badge-success' : 'badge-primary'}">Status: ${sub.submission_status}</span>
          <span class="text-muted" style="font-size:0.85rem;">Submitted: ${formatDate(sub.submitted_at)}</span>
        </div>
        ${sub.faculty_remarks ? `
          <div class="alert alert-info mb-md">
            <strong>Advisor Feedback:</strong><br>${escapeHtml(sub.faculty_remarks)}
          </div>
        ` : '<div class="alert alert-info mb-md">Awaiting advisor evaluation and feedback.</div>'}
      </div>
      <div style="font-weight:700;margin-bottom:6px;">Report Document:</div>
      <div class="card" style="background:var(--bg-tertiary);padding:16px;max-height:360px;overflow-y:auto;white-space:pre-wrap;font-family:monospace;font-size:0.88rem;">${escapeHtml(sub.markdown_content || '(No markdown content available)')}</div>
    `;
    const footerHtml = `<button class="btn btn-ghost" onclick="closeModal()">Close</button>`;
    showModal(titleHtml, bodyHtml, footerHtml);
  } catch (err) {
    showToast(err.message, 'error');
  }
}
window.viewSubmissionReport = viewSubmissionReport;

// ─── PROJECT SWITCH REQUEST ─────────────────────────────

async function openSwitchRequestModal() {
  if (!dashboardData || !dashboardData.project) {
    showToast('You must have an assigned project to request a switch', 'error');
    return;
  }

  let availableProjects = [];
  try {
    const res = await api('/api/student/available-for-switch');
    availableProjects = res.projects || [];
  } catch (err) {
    showToast(err.message || 'Failed to load available projects', 'error');
    return;
  }

  if (availableProjects.length === 0) {
    showToast('There are currently no unclaimed projects available to switch to.', 'warning');
    return;
  }

  const projectOptionsHtml = availableProjects.map(p => {
    const domainTag = p.domain ? `[${p.domain}] ` : '';
    const fullTitle = `${domainTag}${p.title}`;
    const truncated = fullTitle.length > 70 ? fullTitle.substring(0, 68) + '...' : fullTitle;
    return `<option value="${p.id}">${escapeHtml(truncated)}</option>`;
  }).join('');

  const bodyHtml = `
    <form id="switch-request-form" onsubmit="handleSwitchRequestSubmit(event)">
      <div class="card mb-md" style="background:var(--bg-tertiary);padding:12px 16px;border-left:4px solid var(--color-primary);">
        <div style="font-size:0.8rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;">Current Assigned Project:</div>
        <div style="font-weight:700;font-size:1rem;color:var(--text-primary);margin-top:2px;">
          ${escapeHtml(dashboardData.project.title)}
        </div>
        <span class="badge badge-primary" style="font-size:0.7rem;margin-top:4px;">${escapeHtml(dashboardData.project.domain || 'General')}</span>
      </div>

      <div class="form-group">
        <label class="form-label" for="switch-target-project">Desired Target FYP Project <span style="color:#ef4444;">*</span></label>
        <select id="switch-target-project" class="form-input form-select" required>
          <option value="" disabled selected>— Select an available project to switch to —</option>
          ${projectOptionsHtml}
        </select>
        <div class="form-hint" style="font-size:0.78rem;margin-top:4px;">
          Select from ${availableProjects.length} available unclaimed projects.
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="switch-reason">Reason for Project Switch <span style="color:#ef4444;">*</span></label>
        <textarea id="switch-reason" class="form-input" rows="4" required minlength="10" placeholder="Explain in detail why you wish to change your FYP project (academic interests, technical skillset, feasibility, etc.)..."></textarea>
        <div class="form-hint" style="font-size:0.78rem;margin-top:4px;">
          Minimum 10 characters. Your faculty coordinator will review this justification before approving.
        </div>
      </div>

      <div class="alert alert-info" style="font-size:0.82rem;line-height:1.5;margin-top:16px;">
        ℹ️ <strong>Note:</strong> Submitting a switch request does not immediately unassign your current project. You will retain your current project and milestone deadlines until administration reviews and approves your request.
      </div>

      <div class="modal-actions" style="margin-top:20px;display:flex;gap:10px;justify-content:flex-end;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary" id="btn-submit-switch">
          🚀 Submit Switch Request
        </button>
      </div>
    </form>
  `;

  showModal('🔄 Request FYP Project Switch', bodyHtml, '');
}
window.openSwitchRequestModal = openSwitchRequestModal;

async function handleSwitchRequestSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-switch');
  const targetProjectId = document.getElementById('switch-target-project')?.value;
  const reason = document.getElementById('switch-reason')?.value.trim();

  if (!targetProjectId) {
    showToast('Please select a target project to switch to', 'error');
    return;
  }
  if (!reason || reason.length < 10) {
    showToast('Please provide a detailed reason (at least 10 characters)', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:12px;height:12px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Submitting...';
  }

  try {
    const res = await api('/api/student/switch-request', {
      method: 'POST',
      body: { targetProjectId, reason }
    });

    closeModal();
    showToast(res.message || 'Project switch request submitted successfully!', 'success');
    await loadDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🚀 Submit Switch Request';
    }
  }
}
window.handleSwitchRequestSubmit = handleSwitchRequestSubmit;

function cancelPendingSwitchRequest() {
  showConfirmModal({
    title: 'Cancel Switch Request',
    icon: '✕',
    message: 'Are you sure you want to cancel your pending project switch request? You will continue with your current project without changes.',
    confirmText: 'Yes, Cancel Request',
    confirmClass: 'btn-danger',
    onConfirm: async () => {
      try {
        const res = await api('/api/student/switch-request', { method: 'DELETE' });
        showToast(res.message || 'Switch request cancelled', 'success');
        await loadDashboard();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
}
window.cancelPendingSwitchRequest = cancelPendingSwitchRequest;


