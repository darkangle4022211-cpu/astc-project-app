/**
 * Authentication & Authorization Middleware
 * Session-based guards for route protection
 */

/**
 * Requires an authenticated session. Redirects to login if not authenticated.
 */
function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    if (req.xhr || req.headers.accept?.includes('application/json')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return res.redirect('/login.html');
  }
  next();
}

/**
 * Requires a specific role. Must be used AFTER requireAuth.
 * @param {...string} roles - Allowed roles (e.g., 'student', 'faculty', 'super_admin')
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session || !roles.includes(req.session.userRole)) {
      if (req.xhr || req.headers.accept?.includes('application/json')) {
        return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
      }
      return res.redirect('/login.html');
    }
    next();
  };
}

/**
 * Requires that the user's account has been verified by an admin.
 * Must be used AFTER requireAuth.
 */
function requireVerified(req, res, next) {
  if (!req.session.isVerified) {
    if (req.xhr || req.headers.accept?.includes('application/json')) {
      return res.status(403).json({ error: 'Account pending verification. Contact your administrator.' });
    }
    return res.status(403).send('Account pending verification.');
  }
  next();
}

/**
 * Checks if semester is archived. Blocks write operations.
 */
function checkArchived(req, res, next) {
  const { getDb } = require('../db/database');
  const db = getDb();
  const config = db.prepare('SELECT value FROM system_config WHERE key = ?').get('semester_archived');
  if (config && config.value === 'true') {
    if (req.method !== 'GET') {
      return res.status(403).json({ error: 'Semester is archived. No modifications allowed.' });
    }
  }
  next();
}

/**
 * Attaches user data to req for use in controllers.
 * Should run after requireAuth.
 */
function attachUser(req, res, next) {
  if (req.session && req.session.userId) {
    const { getDb } = require('../db/database');
    const db = getDb();
    const user = db.prepare('SELECT id, email, full_name, role, is_verified FROM users WHERE id = ?').get(req.session.userId);
    if (user) {
      req.user = user;
    }
  }
  next();
}

module.exports = { requireAuth, requireRole, requireVerified, checkArchived, attachUser };
