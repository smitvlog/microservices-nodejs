// ============================================================
// PAYMENT SERVICE — index.js (Port 3004)
// Uses node:sqlite (built-in since Node 22.5+)
// ============================================================

const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const morgan = require('morgan');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const logger = require('../shared/logger');
const bus = require('../shared/messageBus');

const app = express();
const PORT = process.env.PORT || 3004;

// ─── DATABASE SETUP ───────────────────────────────────────────
const DB_PATH = path.join(__dirname, 'data', 'payments.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS payments (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id       INTEGER NOT NULL UNIQUE,
    user_id        INTEGER NOT NULL,
    amount         REAL    NOT NULL,
    status         TEXT    NOT NULL DEFAULT 'pending',
    payment_method TEXT    NOT NULL DEFAULT 'card',
    transaction_id TEXT,
    failure_reason TEXT,
    created_at     TEXT    DEFAULT (datetime('now')),
    updated_at     TEXT    DEFAULT (datetime('now'))
  )
`);

logger.info('PaymentService', 'Database initialized');

// ─── PAYMENT GATEWAY SIMULATION ───────────────────────────────
// In production: call Stripe / Razorpay / PayPal SDK here
async function processPaymentWithGateway(amount) {
  await new Promise((r) => setTimeout(r, Math.random() * 400 + 100)); // Simulate latency
  const success = Math.random() < 0.9; // 90% success rate
  return success
    ? { success: true, transactionId: 'TXN_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9).toUpperCase() }
    : { success: false, reason: ['Insufficient funds', 'Card declined', 'Gateway timeout'][Math.floor(Math.random() * 3)] };
}

// ─── EVENT SUBSCRIPTIONS ──────────────────────────────────────
/**
 * Listen for 'order:created' → auto-process payment
 *
 * This is SAGA pattern:
 *   Order Created → (event) → Payment processes → (event) → Order updated → (event) → Email sent
 *
 * Each step is a local transaction + event publish.
 * If payment fails, compensating event triggers stock restore.
 */
bus.subscribe('order:created', async ({ orderId, userId, totalPrice }) => {
  logger.event('PaymentService', 'order:created received', { orderId, totalPrice });

  try {
    // Record pending payment
    db.prepare(
      `INSERT OR IGNORE INTO payments (order_id, user_id, amount, status, payment_method)
       VALUES (?, ?, ?, 'processing', 'card')`
    ).run(orderId, userId, totalPrice);

    // Call payment gateway
    const result = await processPaymentWithGateway(totalPrice);

    if (result.success) {
      db.prepare(
        `UPDATE payments SET status='completed', transaction_id=?, updated_at=datetime('now') WHERE order_id=?`
      ).run(result.transactionId, orderId);

      logger.info('PaymentService', 'Payment completed ✅', { orderId, txn: result.transactionId });
      bus.publish('payment:completed', { orderId, userId, amount: totalPrice, transactionId: result.transactionId, timestamp: new Date().toISOString() });
    } else {
      db.prepare(
        `UPDATE payments SET status='failed', failure_reason=?, updated_at=datetime('now') WHERE order_id=?`
      ).run(result.reason, orderId);

      logger.warn('PaymentService', 'Payment failed ❌', { orderId, reason: result.reason });
      bus.publish('payment:failed', { orderId, userId, reason: result.reason, timestamp: new Date().toISOString() });
    }
  } catch (err) {
    logger.error('PaymentService', 'Processing error', { orderId, error: err.message });
    bus.publish('payment:failed', { orderId, userId, reason: 'Internal error' });
  }
});

// ─── MIDDLEWARE ────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// ─── ROUTES ───────────────────────────────────────────────────

/** POST / — Manual payment trigger (for retries / testing) */
app.post('/', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    const { orderId, amount, paymentMethod = 'card' } = req.body;
    if (!orderId || !amount) return res.status(400).json({ error: 'orderId and amount required' });

    const existing = db.prepare('SELECT * FROM payments WHERE order_id=?').get(orderId);
    if (existing?.status === 'completed')
      return res.status(409).json({ error: 'Already paid', payment: existing });

    const result = await processPaymentWithGateway(amount);

    if (result.success) {
      db.prepare(
        `INSERT OR REPLACE INTO payments (order_id, user_id, amount, status, payment_method, transaction_id)
         VALUES (?, ?, ?, 'completed', ?, ?)`
      ).run(orderId, userId, amount, paymentMethod, result.transactionId);
      bus.publish('payment:completed', { orderId, userId, amount, transactionId: result.transactionId });
      return res.status(201).json({ message: 'Payment successful', payment: db.prepare('SELECT * FROM payments WHERE order_id=?').get(orderId) });
    } else {
      db.prepare(
        `INSERT OR REPLACE INTO payments (order_id, user_id, amount, status, payment_method, failure_reason)
         VALUES (?, ?, ?, 'failed', ?, ?)`
      ).run(orderId, userId, amount, paymentMethod, result.reason);
      bus.publish('payment:failed', { orderId, userId, reason: result.reason });
      return res.status(402).json({ message: 'Payment failed', reason: result.reason });
    }
  } catch (err) {
    res.status(500).json({ error: 'Payment processing failed' });
  }
});

/** GET /order/:orderId — Get payment for a specific order */
app.get('/order/:orderId', (req, res) => {
  const payment = db.prepare('SELECT * FROM payments WHERE order_id=?').get(req.params.orderId);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  res.json({ payment });
});

/** GET /:id — Get payment by ID */
app.get('/:id', (req, res) => {
  const payment = db.prepare('SELECT * FROM payments WHERE id=?').get(req.params.id);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  res.json({ payment });
});

/** GET / — List user's payments */
app.get('/', (req, res) => {
  const userId = req.headers['x-user-id'];
  const payments = db.prepare('SELECT * FROM payments WHERE user_id=? ORDER BY created_at DESC').all(userId || 0);
  res.json({ payments, total: payments.length });
});

app.get('/health', (req, res) => {
  res.json({ status: 'OK', service: 'payment-service', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  logger.info('PaymentService', `Running on http://localhost:${PORT}`);
  console.log(`\n💳 Payment Service running on http://localhost:${PORT}`);
});
