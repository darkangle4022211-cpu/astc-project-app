/**
 * Common Utilities — Shared across all frontend pages
 */

// ─── THEME MANAGEMENT (LIGHT / WHITE THEME DEFAULT) ──────────
function getTheme() {
  return localStorage.getItem('fyp_theme') || 'light';
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('fyp_theme', theme);
  updateThemeToggleButtons(theme);
}

function toggleTheme() {
  const current = getTheme();
  const next = current === 'dark' ? 'light' : 'dark';
  setTheme(next);
}

function updateThemeToggleButtons(theme) {
  document.querySelectorAll('.theme-toggle-btn, #sidebar-theme-toggle').forEach(btn => {
    btn.innerHTML = theme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
    btn.setAttribute('title', theme === 'dark' ? 'Switch to Light / White Theme' : 'Switch to Dark Theme');
  });
}

// Auto-initialize theme
(function initTheme() {
  const theme = getTheme();
  document.documentElement.setAttribute('data-theme', theme);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => updateThemeToggleButtons(theme));
  } else {
    updateThemeToggleButtons(theme);
  }
})();

// ─── API HELPERS ────────────────────────────────────────────
async function api(url, options = {}) {
  const defaults = {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
  };

  const config = { ...defaults, ...options };
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    config.body = JSON.stringify(options.body);
  }
  if (options.body instanceof FormData) {
    delete config.headers['Content-Type']; // Let browser set multipart boundary
  }

  try {
    const response = await fetch(url, config);
    const data = await response.json();

    if (!response.ok) {
      let msg = data.error || `Request failed (${response.status})`;
      if (data.details && Array.isArray(data.details) && data.details.length > 0) {
        msg = data.details.map(d => d.message).join(', ');
      }
      throw new Error(msg);
    }

    return data;
  } catch (err) {
    if (err.message === 'Failed to fetch') {
      throw new Error('Network error. Please check your connection.');
    }
    throw err;
  }
}

// ─── TOAST NOTIFICATIONS ────────────────────────────────────
function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  toast.innerHTML = `<span>${icons[type] || ''} ${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
    if (container.children.length === 0) container.remove();
  }, 5000);
}

// ─── AUTH CHECK ─────────────────────────────────────────────
async function checkAuth(requiredRole = null) {
  try {
    const user = await api('/auth/me');

    if (requiredRole && user.role !== requiredRole && user.role !== 'super_admin') {
      window.location.href = '/login.html';
      return null;
    }

    if (!user.isVerified && user.role === 'student') {
      document.body.innerHTML = `
        <div class="page-center">
          <div class="auth-card text-center">
            <div style="font-size:4rem;margin-bottom:16px;">⏳</div>
            <h2>Account Pending Verification</h2>
            <p class="text-secondary mt-md">Your account is awaiting admin verification. Please check back later or contact your department coordinator.</p>
            <button class="btn btn-outline mt-lg" onclick="logout()">Sign Out</button>
          </div>
        </div>
      `;
      return null;
    }

    return user;
  } catch (err) {
    window.location.href = '/login.html';
    return null;
  }
}

// ─── LOGOUT ─────────────────────────────────────────────────
async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch (e) { /* ignore */ }
  window.location.href = '/login.html';
}

// ─── MODAL HELPERS ──────────────────────────────────────────
function showModal(title, contentHtml, actionsHtml = '') {
  // Remove existing modal
  closeModal();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modal-overlay';
  overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };

  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3>${title}</h3>
        <button class="modal-close" onclick="closeModal()">&times;</button>
      </div>
      <div class="modal-body">${contentHtml}</div>
      ${actionsHtml ? `<div class="modal-actions">${actionsHtml}</div>` : ''}
    </div>
  `;

  document.body.appendChild(overlay);
}

function closeModal() {
  const overlay = document.getElementById('modal-overlay');
  if (overlay) overlay.remove();
  window.dispatchEvent(new CustomEvent('modalClosed'));
}

/**
 * Universal Confirm Modal — Replaces native window.confirm()
 * Works reliably in all browsers, electron webviews, and embedded environments without being blocked.
 */
function showConfirmModal({
  title = 'Please Confirm',
  message = 'Are you sure you want to proceed?',
  confirmText = 'Yes, Proceed',
  confirmClass = 'btn-danger',
  icon = '⚠️',
  onConfirm = async () => {}
}) {
  const contentHtml = `
    <div style="text-align:center;padding:18px 10px;">
      <div style="font-size:3rem;margin-bottom:12px;line-height:1;">${icon}</div>
      <p style="font-size:1.05rem;line-height:1.6;color:var(--text-primary);margin:0;max-width:440px;margin:0 auto;">
        ${escapeHtml(message)}
      </p>
    </div>
  `;

  const actionsHtml = `
    <button class="btn btn-ghost" onclick="closeModal()">Cancel</button>
    <button class="btn ${confirmClass}" id="confirm-modal-action-btn">${escapeHtml(confirmText)}</button>
  `;

  showModal(title, contentHtml, actionsHtml);

  const btn = document.getElementById('confirm-modal-action-btn');
  if (btn) {
    btn.onclick = async () => {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-sm" style="display:inline-block;width:14px;height:14px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;margin-right:6px;"></span> Processing...';
      try {
        await onConfirm();
        closeModal();
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = escapeHtml(confirmText);
        showToast(err.message || 'Action failed', 'error');
      }
    };
  }
}
window.showConfirmModal = showConfirmModal;

// ─── RISK BADGE ─────────────────────────────────────────────
function riskBadge(level) {
  const map = {
    'on-track': '<span class="badge badge-success">✓ On Track</span>',
    'at-risk': '<span class="badge badge-warning">⚠ At Risk</span>',
    'blocked': '<span class="badge badge-danger">✕ Blocked</span>',
    'unclaimed': '<span class="badge badge-muted">— Unclaimed</span>',
  };
  return map[level] || `<span class="badge badge-muted">${level}</span>`;
}

// ─── STATUS BADGE ───────────────────────────────────────────
function statusBadge(status) {
  const map = {
    'approved': '<span class="badge badge-success">Approved</span>',
    'submitted': '<span class="badge badge-info">Submitted</span>',
    'resubmission_requested': '<span class="badge badge-warning">Resubmit</span>',
    'pending': '<span class="badge badge-muted">Pending</span>',
    'processing': '<span class="badge badge-processing">Processing</span>',
    'completed': '<span class="badge badge-success">Completed</span>',
    'failed': '<span class="badge badge-danger">Failed</span>',
  };
  return map[status] || `<span class="badge badge-muted">${status}</span>`;
}

// ─── SCORE DISPLAY ──────────────────────────────────────────
function scoreDisplay(score) {
  if (score === null || score === undefined) return '<span class="text-muted">—</span>';
  const level = score >= 70 ? 'high' : score >= 50 ? 'mid' : 'low';
  return `<span class="score-circle ${level}" style="width:32px;height:32px;font-size:0.8rem;display:inline-flex;align-items:center;justify-content:center;">${score.toFixed(0)}</span>`;
}

// ─── SIDEBAR SETUP ──────────────────────────────────────────
function setupSidebar(user, activeItem) {
  const userInfo = document.getElementById('sidebar-user-info');
  if (userInfo) {
    const initials = user.fullName.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
    userInfo.innerHTML = `
      <div class="sidebar-avatar">${initials}</div>
      <div class="sidebar-user-info">
        <div class="sidebar-user-name">${escapeHtml(user.fullName)}</div>
        <div class="sidebar-user-email">${escapeHtml(user.email)}</div>
      </div>
    `;
  }

  // Set active link & section click handling
  document.querySelectorAll('.sidebar-link').forEach(link => {
    if (link.dataset.section === activeItem) {
      link.classList.add('active');
    }
    link.addEventListener('click', () => {
      document.querySelectorAll('.sidebar-link').forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      const section = link.dataset.section;
      if (section && typeof window.showSection === 'function') {
        window.showSection(section);
      }
    });
  });

  // Mobile toggle
  const toggle = document.getElementById('sidebar-toggle');
  const sidebar = document.getElementById('sidebar');
  if (toggle && sidebar) {
    toggle.addEventListener('click', () => sidebar.classList.toggle('open'));
  }

  // Inject theme toggle button in sidebar footer if not present
  const sidebarFooter = document.querySelector('.sidebar-footer');
  if (sidebarFooter && !document.getElementById('sidebar-theme-toggle')) {
    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'sidebar-theme-toggle';
    toggleBtn.className = 'theme-toggle-btn w-full mt-sm';
    toggleBtn.onclick = toggleTheme;
    toggleBtn.innerHTML = getTheme() === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
    sidebarFooter.appendChild(toggleBtn);
  }
}

// ─── TIMELINE BUILDER ───────────────────────────────────────
function buildTimeline(submissions, currentWeek) {
  let html = '<div class="timeline">';

  for (let week = 1; week <= 16; week++) {
    const sub = submissions.find(s => s.week_number === week);
    let dotClass = 'locked';
    let label = `W${week}`;

    if (sub) {
      dotClass = sub.submission_status === 'approved' ? 'approved'
        : sub.submission_status === 'resubmission_requested' ? 'resubmission'
        : 'submitted';
    } else if (week === currentWeek) {
      dotClass = 'current';
    }

    const isGate = week === 8 || week === 16;
    const gateLabel = week === 8 ? 'Mid' : week === 16 ? 'Final' : '';

    html += `
      <div class="timeline-item" data-week="${week}" title="Week ${week}${gateLabel ? ` — ${gateLabel} Defense` : ''}">
        <div class="timeline-dot ${dotClass} ${isGate ? 'gate' : ''}">${week}</div>
        <span class="timeline-label">${gateLabel || label}</span>
      </div>
    `;

    if (week < 16) {
      html += '<div class="timeline-connector"></div>';
    }
  }

  html += '</div>';
  return html;
}

// ─── UTILITIES ──────────────────────────────────────────────
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function debounce(fn, ms = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// Tab switching
function setupTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const group = tab.closest('.tabs');
      const panels = group.nextElementSibling?.parentElement;

      group.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      if (panels) {
        panels.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        const target = document.getElementById(tab.dataset.tab);
        if (target) target.classList.add('active');
      }
    });
  });
}

// Loading state
function setLoading(element, loading) {
  if (loading) {
    element.disabled = true;
    element.dataset.originalText = element.textContent;
    element.innerHTML = '<span class="spinner spinner-sm" style="display:inline-block;"></span> Loading...';
  } else {
    element.disabled = false;
    element.textContent = element.dataset.originalText || 'Submit';
  }
}
