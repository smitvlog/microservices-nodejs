// ============================================================
// USER SERVICE — index.js (Port 3001)
// Uses node:sqlite (built-in since Node 22.5+, zero install needed)
// ============================================================

const express = require('express');
const { DatabaseSync } = require('node:sqlite'); // Built-in — no npm install!
const bcrypt = require('bcryptjs');
const morgan = require('morgan');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const { signToken } = require('../shared/jwt');
const logger = require('../shared/logger');

const app = express();
const PORT = process.env.PORT || 3001;

// ─── DATABASE SETUP ───────────────────────────────────────────
const DB_PATH = path.join(__dirname, 'data', 'users.db');

// Ensure data directory exists
const fs = require('fs');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    email      TEXT    NOT NULL UNIQUE,
    password   TEXT    NOT NULL,
    role       TEXT    NOT NULL DEFAULT 'user',
    created_at TEXT    DEFAULT (datetime('now'))
  )
`);

logger.info('UserService', 'Database initialized', { path: DB_PATH });

// ─── MIDDLEWARE ────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// ─── ROUTES ───────────────────────────────────────────────────

/**
 * POST /register
 * Body: { name, email, password }
 * Steps: validate → check duplicate → bcrypt hash → DB insert
 */
app.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password)
      return res.status(400).json({ error: 'name, email, and password are required' });
    if (password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing)
      return res.status(409).json({ error: 'Email already registered' });

    // bcrypt: 10 rounds = ~100ms. Slow enough to defeat brute force.
    const hashedPassword = await bcrypt.hash(password, 10);

    const stmt = db.prepare('INSERT INTO users (name, email, password) VALUES (?, ?, ?)');
    const result = stmt.run(name, email, hashedPassword);

    logger.info('UserService', 'User registered', { id: result.lastInsertRowid, email });
    res.status(201).json({ message: 'User registered successfully', userId: result.lastInsertRowid });
  } catch (err) {
    logger.error('UserService', 'Register error', { error: err.message });
    res.status(500).json({ error: 'Registration failed' });
  }
});

/**
 * POST /login
 * Body: { email, password }
 * Returns: JWT token
 */
app.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password)
      return res.status(400).json({ error: 'Email and password are required' });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user)
      return res.status(401).json({ error: 'Invalid credentials' });

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch)
      return res.status(401).json({ error: 'Invalid credentials' });

    // JWT payload — Gateway decodes this and injects x-user-id, x-user-email headers
    const token = signToken({ userId: user.id, email: user.email, role: user.role });

    logger.info('UserService', 'User logged in', { userId: user.id });
    res.json({
      message: 'Login successful',
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    logger.error('UserService', 'Login error', { error: err.message });
    res.status(500).json({ error: 'Login failed' });
  }
});

/**
 * GET /profile
 * Protected — Gateway injects x-user-id header after JWT verification
 */
app.get('/profile', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  const user = db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'User not found' });

  res.json({ user });
});

/**
 * GET /users/:id — Internal endpoint used by other services
 */
app.get('/users/:id', (req, res) => {
  const user = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user });
});

app.get('/health', (req, res) => {
  res.json({ status: 'OK', service: 'user-service', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  logger.info('UserService', `Running on http://localhost:${PORT}`);
  console.log(`\n👤 User Service running on http://localhost:${PORT}`);
});
