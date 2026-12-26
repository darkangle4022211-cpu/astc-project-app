/**
 * FYP Audit Governance Platform — Express Server Entry Point
 */
require('dotenv').config();

const dns = require('dns');
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) {}

const express = require('express');
const session = require('express-session');
const MemoryStore = require('memorystore')(session);
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const path = require('path');

const { initDb, closeDb } = require('./db/database');
const { attachUser } = require('./middleware/auth');

async function startServer() {
  // Initialize database (async for sql.js WASM loading)
  await initDb();
  console.log('[SERVER] Database initialized');

  const app = express();
  const PORT = process.env.PORT || 3000;

  // ─── SECURITY MIDDLEWARE ──────────────────────────────────
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        styleSrcAttr: ["'unsafe-inline'"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        scriptSrcAttr: ["'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
      }
    }
  }));

  // Rate limiting
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 2000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please try again later.' }
  });
  app.use(limiter);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 200,
    skip: (req) => req.path === '/me' || req.path === '/logout',
    message: { error: 'Too many authentication attempts. Please try again later.' }
  });

  // ─── BODY PARSING ─────────────────────────────────────────
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(cookieParser());

  // ─── SESSION (MemoryStore — production-ready for single-server) ──────
  app.use(session({
    store: new MemoryStore({
      checkPeriod: 86400000 // Prune expired entries every 24h
    }),
    name: 'fyp.sid',
    secret: process.env.SESSION_SECRET || 'dev-fallback-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000
    }
  }));

  // Attach user to request
  app.use(attachUser);

  // ─── STATIC FILES ─────────────────────────────────────────
  app.use(express.static(path.join(__dirname, '../public'), {
    index: false
  }));

  // ─── ROOT REDIRECT ────────────────────────────────────────
  app.get('/', (req, res) => {
    if (req.session && req.session.userId) {
      switch (req.session.userRole) {
        case 'student': return res.redirect('/student/dashboard.html');
        case 'super_admin': return res.redirect('/admin/dashboard.html');
        default: return res.redirect('/login.html');
      }
    }
    res.redirect('/login.html');
  });

  // ─── API ROUTES ───────────────────────────────────────────
  app.use('/auth', authLimiter, require('./controllers/authController'));
  app.use('/api/student', require('./controllers/studentController'));
  app.use('/api/admin', require('./controllers/adminController'));

  // ─── ERROR HANDLING ───────────────────────────────────────
  app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File too large. Maximum size is 5MB.' });
    }
    if (err.message && err.message.includes('Only .md')) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  });

  app.use((err, req, res, next) => {
    console.error('[SERVER] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  app.use((req, res) => {
    if (req.accepts('html')) {
      res.status(404).send(`
        <!DOCTYPE html>
        <html><head><title>404 — Not Found</title>
        <style>body{font-family:'Segoe UI',sans-serif;background:#0f0f23;color:#e0e0e0;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;}
        .container{text-align:center;}.code{font-size:120px;font-weight:bold;background:linear-gradient(135deg,#667eea,#764ba2);-webkit-background-clip:text;-webkit-text-fill-color:transparent;}
        a{color:#667eea;text-decoration:none;}</style></head>
        <body><div class="container"><div class="code">404</div><p>Page not found</p><a href="/">← Back to Dashboard</a></div></body></html>
      `);
    } else {
      res.status(404).json({ error: 'Not found' });
    }
  });

  // ─── START SERVER ─────────────────────────────────────────
  const server = app.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════════════════╗');
    console.log('║   🎓 FYP Audit Governance Platform                  ║');
    console.log(`║   Server running at http://localhost:${PORT}            ║`);
    console.log('║   Default admin: admin@fyp.local / admin123         ║');
    console.log('╚══════════════════════════════════════════════════════╝');
    console.log('');

    // Start background scheduler
    const scheduler = require('./services/schedulerService');
    scheduler.start();
  });

  // ─── GRACEFUL SHUTDOWN ────────────────────────────────────
  async function shutdown(signal) {
    console.log(`\n[SERVER] ${signal} received. Shutting down gracefully...`);

    const scheduler = require('./services/schedulerService');
    scheduler.stop();

    try {
      const pdfService = require('./services/pdfService');
      await pdfService.closeBrowser();
    } catch (e) { /* ignore */ }

    server.close(() => {
      closeDb();
      console.log('[SERVER] Shutdown complete.');
      process.exit(0);
    });

    setTimeout(() => {
      console.error('[SERVER] Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Start the server
startServer().catch(err => {
  console.error('[SERVER] Failed to start:', err);
  process.exit(1);
});
