// ============================================================
// ORDER SERVICE — index.js (Port 3003)
// Uses node:sqlite (built-in since Node 22.5+)
// ============================================================

const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const axios = require('axios');
const morgan = require('morgan');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const logger = require('../shared/logger');
const bus = require('../shared/messageBus');

const app = express();
const PORT = process.env.PORT || 3003;

// In Docker: use service name (e.g., http://product-service:3002)
// Locally:   use localhost
const PRODUCT_SERVICE_URL = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002';

// ─── DATABASE SETUP ───────────────────────────────────────────
const DB_PATH = path.join(__dirname, 'data', 'orders.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS orders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    product_id   INTEGER NOT NULL,
    product_name TEXT    NOT NULL,
    quantity     INTEGER NOT NULL DEFAULT 1,
    unit_price   REAL    NOT NULL,
    total_price  REAL    NOT NULL,
    status       TEXT    NOT NULL DEFAULT 'pending',
    created_at   TEXT    DEFAULT (datetime('now')),
    updated_at   TEXT    DEFAULT (datetime('now'))
  )
`);

logger.info('OrderService', 'Database initialized');

// ─── EVENT SUBSCRIPTIONS ──────────────────────────────────────
// Order Service LISTENS for payment events to update order status

bus.subscribe('payment:completed', (data) => {
  logger.event('OrderService', 'payment:completed', data);
  db.prepare(
    "UPDATE orders SET status='paid', updated_at=datetime('now') WHERE id=?"
  ).run(data.orderId);
  logger.info('OrderService', 'Order marked as paid', { orderId: data.orderId });
});

bus.subscribe('payment:failed', (data) => {
  logger.event('OrderService', 'payment:failed', data);
  db.prepare(
    "UPDATE orders SET status='payment_failed', updated_at=datetime('now') WHERE id=?"
  ).run(data.orderId);
});

// ─── MIDDLEWARE ────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// ─── ROUTES ───────────────────────────────────────────────────

/**
 * POST /
 * Create a new order
 *
 * SYNC:  Calls Product Service to validate + reduce stock
 * ASYNC: Publishes 'order:created' → Payment + Notification react
 */
app.post('/', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    const { productId, quantity = 1 } = req.body;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    if (!productId) return res.status(400).json({ error: 'productId is required' });
    if (quantity < 1) return res.status(400).json({ error: 'Quantity must be at least 1' });

    // ── SYNC call to Product Service ──
    logger.info('OrderService', 'Validating product via Product Service', { productId });
    let product;
    try {
      const resp = await axios.get(`${PRODUCT_SERVICE_URL}/${productId}`);
      product = resp.data.product;
    } catch (err) {
      if (err.response?.status === 404)
        return res.status(404).json({ error: 'Product not found' });
      return res.status(503).json({ error: 'Product Service unavailable' });
    }

    if (product.stock < quantity)
      return res.status(400).json({ error: 'Insufficient stock', available: product.stock });

    // ── Insert order ──
    const totalPrice = product.price * quantity;
    const result = db.prepare(
      `INSERT INTO orders (user_id, product_id, product_name, quantity, unit_price, total_price, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`
    ).run(userId, productId, product.name, quantity, product.price, totalPrice);
    const orderId = result.lastInsertRowid;

    // ── SYNC: Reduce stock ──
    try {
      await axios.patch(`${PRODUCT_SERVICE_URL}/${productId}/stock`, { quantity: -quantity });
    } catch (err) {
      // Rollback order if stock update fails
      db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
      logger.error('OrderService', 'Stock update failed, rolling back', { orderId });
      return res.status(503).json({ error: 'Failed to update inventory' });
    }

    // ── ASYNC: Publish event (non-blocking) ──
    // Payment + Notification Services react to this independently
    bus.publish('order:created', {
      orderId,
      userId,
      productId,
      productName: product.name,
      quantity,
      totalPrice,
      timestamp: new Date().toISOString(),
    });

    logger.info('OrderService', 'Order created', { orderId, totalPrice });
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    res.status(201).json({ message: 'Order placed! Payment processing...', order });
  } catch (err) {
    logger.error('OrderService', 'Error', { error: err.message });
    res.status(500).json({ error: 'Failed to create order' });
  }
});

/** GET / — List current user's orders */
app.get('/', (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });
  const orders = db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC').all(userId);
  res.json({ orders, total: orders.length });
});

/** GET /:id — Get specific order (user can only see their own) */
app.get('/:id', (req, res) => {
  const userId = req.headers['x-user-id'];
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (String(order.user_id) !== String(userId))
    return res.status(403).json({ error: 'Access denied' });
  res.json({ order });
});

/** PATCH /:id/cancel — Cancel a pending order */
app.patch('/:id/cancel', async (req, res) => {
  const userId = req.headers['x-user-id'];
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (String(order.user_id) !== String(userId)) return res.status(403).json({ error: 'Access denied' });
  if (order.status !== 'pending')
    return res.status(400).json({ error: `Cannot cancel order with status: ${order.status}` });

  // Restore stock
  try {
    await axios.patch(`${PRODUCT_SERVICE_URL}/${order.product_id}/stock`, { quantity: order.quantity });
  } catch (err) {
    logger.warn('OrderService', 'Could not restore stock on cancel');
  }

  db.prepare("UPDATE orders SET status='cancelled', updated_at=datetime('now') WHERE id=?").run(order.id);
  bus.publish('order:cancelled', { orderId: order.id, userId, productId: order.product_id });
  res.json({ message: 'Order cancelled', orderId: order.id });
});

app.get('/health', (req, res) => {
  res.json({ status: 'OK', service: 'order-service', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  logger.info('OrderService', `Running on http://localhost:${PORT}`);
  console.log(`\n🛒 Order Service running on http://localhost:${PORT}`);
});
