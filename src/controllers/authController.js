/**
 * Auth Controller — Registration, Login, Logout
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db/database');
const { loginRules, registerRules, validate } = require('../middleware/validation');

const router = express.Router();

// POST /auth/register
router.post('/register', registerRules, validate, async (req, res) => {
  try {
    const db = getDb();
    const { email, password, fullName } = req.body;

    // Check if email already exists
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 12);
    const userId = uuidv4();

    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role, is_verified)
      VALUES (?, ?, ?, ?, 'student', 1)
    `).run(userId, email, passwordHash, fullName);

    // Log the registration
    db.prepare(`
      INSERT INTO audit_logs (id, actor_id, action_type, payload_diff)
      VALUES (?, ?, 'user_registered', ?)
    `).run(uuidv4(), userId, JSON.stringify({ email, fullName }));

    res.status(201).json({
      message: 'Registration successful. You can now log in and select your FYP project.',
      userId
    });
  } catch (err) {
    console.error('[AUTH] Registration error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// POST /auth/login
router.post('/login', loginRules, validate, async (req, res) => {
  try {
    const db = getDb();
    const { email, password } = req.body;
    const identifier = (email || '').trim().toLowerCase();

    // 1. Exact email match (case-insensitive)
    let user = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(identifier);

    // 2. Full name / username match
    if (!user) {
      user = db.prepare('SELECT * FROM users WHERE LOWER(full_name) = ?').get(identifier);
    }

    // 3. Username prefix before @ (e.g. 'admin' for 'admin@fyp.local')
    if (!user) {
      user = db.prepare("SELECT * FROM users WHERE LOWER(SUBSTR(email, 1, INSTR(email, '@') - 1)) = ?").get(identifier);
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid email/username or password.' });
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email/username or password.' });
    }

    // Regenerate session to prevent fixation
    req.session.regenerate((err) => {
      if (err) {
        console.error('[AUTH] Session regeneration error:', err);
        return res.status(500).json({ error: 'Login failed.' });
      }

      req.session.userId = user.id;
      req.session.userRole = user.role;
      req.session.userEmail = user.email;
      req.session.userName = user.full_name;
      req.session.isVerified = !!user.is_verified;

      req.session.save((saveErr) => {
        if (saveErr) {
          console.error('[AUTH] Session save error:', saveErr);
          return res.status(500).json({ error: 'Login failed.' });
        }

        // Determine redirect based on role
        let redirect = '/login.html';
        switch (user.role) {
          case 'student':
            redirect = '/student/dashboard.html';
            break;
          case 'super_admin':
            redirect = '/admin/dashboard.html';
            break;
        }

        res.json({
          message: 'Login successful',
          user: {
            id: user.id,
            email: user.email,
            fullName: user.full_name,
            role: user.role,
            isVerified: !!user.is_verified
          },
          redirect
        });
      });
    });
  } catch (err) {
    console.error('[AUTH] Login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

// POST /auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('[AUTH] Logout error:', err);
      return res.status(500).json({ error: 'Logout failed.' });
    }
    res.clearCookie('fyp.sid');
    res.json({ message: 'Logged out successfully', redirect: '/login.html' });
  });
});

// GET /auth/me — Get current session user info
router.get('/me', (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  res.json({
    id: req.session.userId,
    email: req.session.userEmail,
    fullName: req.session.userName,
    role: req.session.userRole,
    isVerified: req.session.isVerified
  });
});

module.exports = router;
