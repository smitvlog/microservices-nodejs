// ============================================================
// NOTIFICATION SERVICE — index.js (Port 3005)
// ============================================================
// Responsibilities:
//   - Listen to events from all other services
//   - Log notifications (simulate sending emails/SMS/push)
//   - Expose notification history via API
//
// This service has NO DATABASE — it just logs events.
// In production: Use Nodemailer, Twilio, Firebase Cloud Messaging, etc.
//
// Why a separate Notification Service?
//   - Communication methods can change (email → push → SMS) without
//     touching Order or Payment logic
//   - One central place for all notification templates
//   - Easy to add retry logic for failed notifications
//   - Can be scaled independently if notification volume is high
//
// Events it listens to:
//   - order:created      → "Your order has been placed!"
//   - payment:completed  → "Payment confirmed! Order is being processed."
//   - payment:failed     → "Payment failed. Please try again."
//   - order:cancelled    → "Your order has been cancelled."
// ============================================================

const express = require('express');
const morgan = require('morgan');
const logger = require('../shared/logger');
const bus = require('../shared/messageBus');

const app = express();
const PORT = process.env.PORT || 3005;

// ─────────────────────────────────────────
// In-memory notification log
// In production: store in DB, send via email/SMS API
// ─────────────────────────────────────────
const notifications = [];

function createNotification(type, userId, message, data = {}) {
  const notification = {
    id: notifications.length + 1,
    type,
    userId,
    message,
    data,
    timestamp: new Date().toISOString(),
    sent: true, // In production: false until actually sent
  };
  notifications.push(notification);
  return notification;
}

// ─────────────────────────────────────────
// SIMULATE SENDING
// In production: replace console.log with nodemailer.sendMail()
// ─────────────────────────────────────────
function sendEmail(to, subject, body) {
  logger.info('NotificationService', `📧 EMAIL SENT to user ${to}`, { subject });
  console.log(`\n   ┌─────────────────────────────────`);
  console.log(`   │ TO:      User #${to}`);
  console.log(`   │ SUBJECT: ${subject}`);
  console.log(`   │ BODY:    ${body}`);
  console.log(`   └─────────────────────────────────\n`);
}

// ─────────────────────────────────────────
// EVENT SUBSCRIPTIONS
// This service subscribes to ALL major events
// ─────────────────────────────────────────

bus.subscribe('order:created', (data) => {
  logger.event('NotificationService', 'order:created', data);

  const msg = `Order #${data.orderId} placed for ${data.productName} × ${data.quantity}. Processing payment of ₹${data.totalPrice.toFixed(2)}...`;
  const n = createNotification('order_placed', data.userId, msg, data);

  sendEmail(data.userId, `Order #${data.orderId} Confirmed!`, msg);
});

bus.subscribe('payment:completed', (data) => {
  logger.event('NotificationService', 'payment:completed', data);

  const msg = `Payment of ₹${data.amount.toFixed(2)} completed for Order #${data.orderId}. Transaction ID: ${data.transactionId}`;
  const n = createNotification('payment_success', data.userId, msg, data);

  sendEmail(data.userId, `Payment Successful ✅`, msg);
});

bus.subscribe('payment:failed', (data) => {
  logger.event('NotificationService', 'payment:failed', data);

  const msg = `Payment failed for Order #${data.orderId}. Reason: ${data.reason}. Please retry.`;
  const n = createNotification('payment_failed', data.userId, msg, data);

  sendEmail(data.userId, `Payment Failed ❌ — Action Required`, msg);
});

bus.subscribe('order:cancelled', (data) => {
  logger.event('NotificationService', 'order:cancelled', data);

  const msg = `Order #${data.orderId} has been cancelled. Refund will be processed in 3-5 business days.`;
  const n = createNotification('order_cancelled', data.userId, msg, data);

  sendEmail(data.userId, `Order #${data.orderId} Cancelled`, msg);
});

// ─────────────────────────────────────────
// MIDDLEWARE & ROUTES
// ─────────────────────────────────────────
app.use(express.json());
app.use(morgan('dev'));

/**
 * GET /
 * Get all notifications (or filter by userId)
 */
app.get('/', (req, res) => {
  const userId = req.query.userId || req.headers['x-user-id'];
  const filtered = userId
    ? notifications.filter((n) => String(n.userId) === String(userId))
    : notifications;

  res.json({
    notifications: filtered.reverse(), // newest first
    total: filtered.length,
  });
});

/**
 * GET /health
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    service: 'notification-service',
    notificationsCount: notifications.length,
    timestamp: new Date().toISOString(),
  });
});

app.listen(PORT, () => {
  logger.info('NotificationService', `Running on http://localhost:${PORT}`);
  console.log(`\n🔔 Notification Service running on http://localhost:${PORT}`);
  console.log('   Listening to events: order:created, payment:completed, payment:failed, order:cancelled');
  console.log('   GET /  — View notification history\n');
});
