# 📚 MICROSERVICES IN NODE.JS — COMPLETE EXPLANATION
## What I Actually Built and Why Every Decision Was Made

---

## 🗂 Project Structure

```
microservices-project/
├── shared/
│   ├── jwt.js            ← Shared JWT sign/verify
│   ├── logger.js         ← Colored structured logger
│   └── messageBus.js     ← EventEmitter (simulates Kafka)
│
├── api-gateway/
│   ├── package.json
│   └── index.js          ← Port 3000 — Entry point for ALL clients
│
├── user-service/
│   ├── package.json
│   └── index.js          ← Port 3001 — Register, Login, Profile
│
├── product-service/
│   ├── package.json
│   └── index.js          ← Port 3002 — Product CRUD, Stock management
│
├── order-service/
│   ├── package.json
│   └── index.js          ← Port 3003 — Create/view/cancel orders
│
├── payment-service/
│   ├── package.json
│   └── index.js          ← Port 3004 — Payment processing (Saga pattern)
│
├── notification-service/
│   ├── package.json
│   └── index.js          ← Port 3005 — Event listener, email simulator
│
├── start-all.js          ← Starts ALL services in one command
├── test-api.sh           ← Test every endpoint via curl
├── package.json          ← Root package with install:all script
└── EXPLANATION.md        ← This file
```

---

## 🧠 Core Concept: Why Microservices?

### Monolith (What NOT to do at scale):
```
[Everything in one app]
├── user logic
├── product logic
├── order logic
└── payment logic
     ↓ ONE database
     ↓ If any module crashes, EVERYTHING crashes
     ↓ Can't scale just the product catalog independently
```

### Microservices (What we built):
```
User Service    → users.db
Product Service → products.db
Order Service   → orders.db
Payment Service → payments.db
```
Each service owns its data, deploys independently, scales independently, and fails independently (fault isolation).

---

## 🌐 API Gateway — The Bouncer

**File:** api-gateway/index.js

```
Client Request
     │
     ▼
┌─────────────────────────────┐
│         API GATEWAY          │
│  1. Rate Limit (100/15min)  │
│  2. Security Headers (Helmet)│
│  3. CORS                    │
│  4. JWT Verification        │──── If invalid: 401 Unauthorized
│  5. Proxy to Service        │
└─────────────────────────────┘
     │
     ├── /users/*    → User Service    (3001)
     ├── /products/* → Product Service (3002)
     ├── /orders/*   → Order Service   (3003)
     └── /payments/* → Payment Service (3004)
```

### Why JWT at the Gateway?
Instead of EVERY service checking the JWT, the Gateway checks it ONCE.
After verification, it injects trusted headers:
- `x-user-id: "42"`
- `x-user-email: "john@test.com"`
- `x-user-role: "user"`

Services trust these headers (network policy prevents external access in prod).

### Public Routes (No JWT needed):
- `POST /users/register` — Creating account (obviously no token yet)
- `POST /users/login` — Logging in (no token yet)
- `GET  /products` — Anyone can browse products

---

## 👤 User Service — Authentication

**File:** user-service/index.js | Port: **3001**

### Password Security (bcrypt):
```javascript
// WRONG — never store plain text:
db.insert({ password: "mypassword" })

// RIGHT — bcrypt hashes with random salt:
const hash = await bcrypt.hash("mypassword", 10);
// Stored: "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LPVyknmQq.8"

// Comparing (bcrypt extracts salt from hash automatically):
const match = await bcrypt.compare("mypassword", hash); // → true
```
10 rounds = ~100ms to hash = slow enough to defeat brute force, fast enough for UX.

### JWT Token Structure:
```javascript
// Payload encoded in token:
{
  userId: 42,
  email: "john@test.com",
  role: "user",
  iat: 1717000000,  // Issued At
  exp: 1717086400   // Expires (24h later)
}
```

### Endpoints:
```
POST /register → Validate → Hash password → Save to DB → Return userId
POST /login    → Find user → bcrypt.compare() → Sign JWT → Return token
GET  /profile  → Read x-user-id header (set by Gateway) → Return user
```

---

## 📦 Product Service — Catalog Management

**File:** product-service/index.js | Port: **3002**

### Features:
- Filtering: `GET /products?category=electronics&minPrice=1000`
- Stock management: `PATCH /:id/stock` (called by Order Service)
- Auto-seeded with 5 sample products on first run

### Why separate from orders?
If 10,000 users browse products but only 100 place orders, you can scale Product Service to 10 replicas but keep Order Service at 2. **Horizontal scaling per service** = massive cost saving.

---

## 🛒 Order Service — TWO Communication Patterns

**File:** order-service/index.js | Port: **3003**

This service uses BOTH communication patterns.

### Pattern 1: Synchronous REST (Tight coupling, immediate feedback)
```
Order Service ──HTTP GET──→ Product Service
              ←── product + price ──
(if product not found → reject order immediately)
```
Used for: Validating product exists (we need answer NOW)
Used for: Reducing stock (we need to know if it worked)

### Pattern 2: Asynchronous Events (Loose coupling, eventual consistency)
```
Order Service ──publishes──→ [Message Bus] ──delivers──→ Payment Service
                                           ──delivers──→ Notification Service
```
Used for: Payment processing (we don't need to wait for it)

### The Full Order Flow:
```
Step 1: Client sends POST /orders {productId: 1, quantity: 2}
Step 2: Order Service calls Product Service → GET /1 → validates
Step 3: Order Service calls Product Service → PATCH /1/stock {qty: -2}
Step 4: Order inserted with status='pending'
Step 5: PUBLISH 'order:created' event (NON-BLOCKING)
Step 6: Order Service IMMEDIATELY returns response to client ← fast!

[In background, asynchronously...]
Step 7: Payment Service RECEIVES 'order:created' event
Step 8: Payment processes (simulated 100-500ms delay)
Step 9: PUBLISH 'payment:completed' OR 'payment:failed'
Step 10: Order Service updates status, Notification sends email
```

---

## 💳 Payment Service — Saga Pattern + Event-Driven

**File:** payment-service/index.js | Port: **3004**

### What is the Saga Pattern?
Instead of a SINGLE transaction across multiple services (impossible in microservices):

Use SAGAS — a sequence of local transactions, each publishing events:
```
Order Created  → publishes → order:created
Payment Done   → publishes → payment:completed
Notification   → publishes → notification:sent

If payment FAILS:
Payment Failed → publishes → payment:failed
Order Service  → listens  → updates status to 'payment_failed'
```

### Payment Simulation:
```javascript
// 90% success rate — simulates real gateway behavior
const success = Math.random() < 0.9;
// In production: Replace with stripe.paymentIntents.create(...)
```

---

## 🔔 Notification Service — Pure Event Consumer

**File:** notification-service/index.js | Port: **3005**

This service has NO REST calls to other services. It ONLY listens to events and reacts.

Events it handles:
- `order:created` → "Your order has been placed!"
- `payment:completed` → "Payment confirmed!"
- `payment:failed` → "Payment failed. Please retry."
- `order:cancelled` → "Order cancelled. Refund processing..."

### Why isolate notifications?
Without this: every service would need email/SMS/push logic — tight coupling.
With this: services just publish ONE event, notifications handles ALL channels.

---

## 🔗 Shared Modules Explained

### shared/messageBus.js — The Event System
```javascript
// PUBLISH (Order Service):
bus.publish('order:created', { orderId: 1, amount: 999 });

// SUBSCRIBE (Payment Service):
bus.subscribe('order:created', async (data) => {
  // Process payment
});
```

In Production (Kafka equivalent):
```javascript
// Producer:
await producer.send({
  topic: 'order-created',
  messages: [{ value: JSON.stringify(data) }]
});

// Consumer:
await consumer.subscribe({ topic: 'order-created' });
```

### shared/jwt.js — Token Signing & Verification
```javascript
const token = signToken({ userId: 42, email: 'john@test.com' });
// → "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOjQyfQ...."

const payload = verifyToken(token);
// → { userId: 42, email: 'john@test.com', iat: ..., exp: ... }
// Throws: JsonWebTokenError if invalid/expired
```

---

## 🔒 Security Patterns Used

| Pattern | Implementation | Why |
|---------|----------------|-----|
| Password hashing | bcrypt (10 rounds) | Never store plain passwords |
| JWT Auth | jsonwebtoken (HS256) | Stateless — no DB lookup per request |
| Rate limiting | express-rate-limit | Prevent DDoS / brute force |
| Security headers | Helmet.js | Prevent XSS, clickjacking, etc. |
| Input validation | Manual checks | Prevent bad data |
| Role-based headers | x-user-role header | Gateway enforces roles |

---

## 🐳 Production Architecture (What to Add Next)

### Docker — Each service in its own container:
```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY . .
EXPOSE 3001
CMD ["node", "index.js"]
```

### Replace messageBus with Kafka:
```javascript
// Replace: bus.publish('order:created', data)
// With:
await kafkaProducer.send({
  topic: 'order-created',
  messages: [{ value: JSON.stringify(data) }]
});
```

### Replace SQLite with PostgreSQL:
```javascript
// Replace: const db = new Database('users.db')
// With:
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
```

---

## 🧪 How to Test

### Start everything:
```bash
cd microservices-project
npm run install:all
npm start
```

### Run automated tests:
```bash
chmod +x test-api.sh
./test-api.sh
```

### Manual curl commands:
```bash
# 1. Register
curl -X POST http://localhost:3000/users/register \
  -H "Content-Type: application/json" \
  -d '{"name":"John","email":"john@test.com","password":"pass123"}'

# 2. Login → copy token from response
curl -X POST http://localhost:3000/users/login \
  -H "Content-Type: application/json" \
  -d '{"email":"john@test.com","password":"pass123"}'

# 3. List products (no auth)
curl http://localhost:3000/products

# 4. Place order (watch terminal for event chain!)
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN_HERE" \
  -d '{"productId":1,"quantity":1}'
```

---

## ✅ What You Learned From This Project

1. **API Gateway Pattern** — Single entry point, JWT auth at edge
2. **Database-per-Service** — Each service owns its own data
3. **Synchronous REST** — Direct HTTP calls for immediate data needs
4. **Asynchronous Events** — Message bus for decoupled workflows
5. **Saga Pattern** — Distributed transactions without 2-phase commit
6. **JWT Authentication** — Stateless auth with header propagation
7. **Service Health Checks** — `/health` endpoints for monitoring
8. **Fault Isolation** — If Payment crashes, orders still work
9. **Horizontal Scaling** — Each service scales independently
10. **Shared Libraries** — JWT, logger, messageBus reused across services

This covers **90% of what real Node.js backend engineers do daily**.
