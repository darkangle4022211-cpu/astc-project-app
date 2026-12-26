document.addEventListener('DOMContentLoaded', () => {
  // If already logged in, redirect
  api('/auth/me').then(user => {
    if (user && user.id) {
      switch (user.role) {
        case 'student': window.location.href = '/student/dashboard.html'; break;
        case 'super_admin': window.location.href = '/admin/dashboard.html'; break;
      }
    }
  }).catch(() => { /* not logged in */ });

  const form = document.getElementById('login-form');
  const btn = document.getElementById('login-btn');
  const alertArea = document.getElementById('alert-area');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertArea.innerHTML = '';

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !password) {
      alertArea.innerHTML = '<div class="alert alert-warning">Please fill in all fields.</div>';
      return;
    }

    setLoading(btn, true);

    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: { email, password }
      });

      showToast(data.message || 'Login successful!');
      setTimeout(() => {
        window.location.href = data.redirect || '/';
      }, 300);
    } catch (err) {
      alertArea.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
      setLoading(btn, false);
    }
  });
});
