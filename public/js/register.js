document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('register-form');
  const btn = document.getElementById('register-btn');
  const alertArea = document.getElementById('alert-area');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertArea.innerHTML = '';

    const fullName = document.getElementById('fullName').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const confirmPassword = document.getElementById('confirmPassword').value;

    // Client-side validation
    if (!fullName || !email || !password || !confirmPassword) {
      alertArea.innerHTML = '<div class="alert alert-warning">Please fill in all fields.</div>';
      return;
    }

    if (password.length < 8) {
      alertArea.innerHTML = '<div class="alert alert-warning">Password must be at least 8 characters.</div>';
      return;
    }

    if (!/[A-Z]/.test(password)) {
      alertArea.innerHTML = '<div class="alert alert-warning">Password must contain at least one uppercase letter.</div>';
      return;
    }

    if (!/[0-9]/.test(password)) {
      alertArea.innerHTML = '<div class="alert alert-warning">Password must contain at least one number.</div>';
      return;
    }

    if (password !== confirmPassword) {
      alertArea.innerHTML = '<div class="alert alert-danger">Passwords do not match.</div>';
      return;
    }

    setLoading(btn, true);

    try {
      const data = await api('/auth/register', {
        method: 'POST',
        body: { fullName, email, password, confirmPassword }
      });

      alertArea.innerHTML = `
        <div class="alert alert-success">
          ✅ ${escapeHtml(data.message)}<br>
          <small>You'll be notified once your account is verified.</small>
        </div>
      `;
      form.reset();
      setLoading(btn, false);

    } catch (err) {
      alertArea.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
      setLoading(btn, false);
    }
  });
});
