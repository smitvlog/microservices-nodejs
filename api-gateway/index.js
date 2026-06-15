// ============================================================
// API GATEWAY — index.js
// ============================================================
// The Gateway is the SINGLE ENTRY POINT for all clients.
// Instead of clients knowing each service's port/host,
// they only talk to the Gateway (port 3000).
//
// Responsibilities:
//   1. Rate Limiting     — protect against abuse (100 req/15min)
//   2. Security Headers  — Helmet adds HTTP security headers
//   3. CORS              — allow cross-origin requests
//   4. JWT Verification  — check token BEFORE forwarding
//   5. Proxy             — forward request to correct service
//
// Flow:
//   Client → Gateway(3000) → [rate limit] → [JWT check] → [proxy] → Service
// ============================================================

const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const { verifyToken } = require('../shared/jwt');

const app = express();
const PORT = process.env.PORT || 3000;

// ─────────────────────────────────────────
// MIDDLEWARE STACK (runs on every request)
// ─────────────────────────────────────────

// 1. Security headers (prevents XSS, clickjacking, etc.)
app.use(helmet());

// 2. CORS — allow all origins in dev (restrict in production)
app.use(cors());

// 3. Request logging — shows [METHOD] [URL] [STATUS] [RESPONSE_TIME]
app.use(morgan('dev'));

// 4. Rate Limiting — max 100 requests per 15 minutes per IP
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: { error: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// ─────────────────────────────────────────
// JWT VERIFICATION MIDDLEWARE
// Applied to all routes EXCEPT /users/register and /users/login
// ─────────────────────────────────────────
const PUBLIC_ROUTES = [
  { path: '/users/register', method: 'POST' },
  { path: '/users/login',    method: 'POST' },
  { path: '/products',       method: 'GET'  },
];

function authMiddleware(req, res, next) {
  // Check if this is a public route (no auth needed)
  const isPublic = PUBLIC_ROUTES.some(
    (r) => req.path.startsWith(r.path) && req.method === r.method
  );

  if (isPublic) return next(); // Skip auth for public routes

  // Extract token from Authorization header
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.split(' ')[1];

  try {
    // Verify JWT — throws if expired or tampered
    const decoded = verifyToken(token);

    // Inject user info into headers so downstream services know who's calling
    req.headers['x-user-id']    = decoded.userId;
    req.headers['x-user-email'] = decoded.email;
    req.headers['x-user-role']  = decoded.role || 'user';

    next(); // Token valid, proceed to proxy
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

app.use(authMiddleware);

// ─────────────────────────────────────────
// PROXY ROUTES
// Each /prefix routes to the corresponding service
// ─────────────────────────────────────────

// Users Service (port 3001)
// /users/register → http://localhost:3001/register
app.use(
  '/users',
  createProxyMiddleware({
    target: 'http://localhost:3001',
    changeOrigin: true,
    pathRewrite: { '^/users': '' }, // Strip /users prefix before forwarding
    on: {
      error: (err, req, res) => {
        console.error('[Gateway] User Service Error:', err.message);
        res.status(503).json({ error: 'User Service unavailable' });
      },
    },
  })
);

// Product Service (port 3002)
app.use(
  '/products',
  createProxyMiddleware({
    target: 'http://localhost:3002',
    changeOrigin: true,
    pathRewrite: { '^/products': '' },
    on: {
      error: (err, req, res) => {
        console.error('[Gateway] Product Service Error:', err.message);
        res.status(503).json({ error: 'Product Service unavailable' });
      },
    },
  })
);

// Order Service (port 3003)
app.use(
  '/orders',
  createProxyMiddleware({
    target: 'http://localhost:3003',
    changeOrigin: true,
    pathRewrite: { '^/orders': '' },
    on: {
      error: (err, req, res) => {
        console.error('[Gateway] Order Service Error:', err.message);
        res.status(503).json({ error: 'Order Service unavailable' });
      },
    },
  })
);

// Payment Service (port 3004)
app.use(
  '/payments',
  createProxyMiddleware({
    target: 'http://localhost:3004',
    changeOrigin: true,
    pathRewrite: { '^/payments': '' },
    on: {
      error: (err, req, res) => {
        console.error('[Gateway] Payment Service Error:', err.message);
        res.status(503).json({ error: 'Payment Service unavailable' });
      },
    },
  })
);

// ─────────────────────────────────────────
// HEALTH CHECK — used by load balancers / k8s probes
// ─────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    service: 'api-gateway',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// ─────────────────────────────────────────
// GLOBAL ERROR HANDLER
// ─────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[Gateway] Unhandled Error:', err);
  res.status(500).json({ error: 'Internal Gateway Error' });
});

app.listen(PORT, () => {
  console.log(`\n🚀 API Gateway running on http://localhost:${PORT}`);
  console.log('📋 Routes:');
  console.log('   /users/*    → User Service    (http://localhost:3001)');
  console.log('   /products/* → Product Service (http://localhost:3002)');
  console.log('   /orders/*   → Order Service   (http://localhost:3003)');
  console.log('   /payments/* → Payment Service (http://localhost:3004)');
  console.log('   /health     → Health Check\n');
});
