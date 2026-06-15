// ============================================================
// START ALL SERVICES — start-all.js
// ============================================================
// This script starts ALL microservices from a single command.
// Equivalent to running each service individually in separate terminals.
//
// Usage: node start-all.js
//
// In production: each service runs in its OWN Docker container
// In development: this orchestrator is convenient for local testing
//
// WHY this approach?
//   - Since all services share the messageBus (EventEmitter), they MUST
//     run in the same Node.js process to communicate via events.
//   - If you separate into different processes, use Redis Pub/Sub or Kafka
//     for the message bus instead of the in-memory EventEmitter.
//
// Services started:
//   - User Service      (port 3001)
//   - Product Service   (port 3002)
//   - Order Service     (port 3003)
//   - Payment Service   (port 3004)
//   - Notification Svc  (port 3005)
//   - API Gateway       (port 3000)
// ============================================================

console.log('\n' + '═'.repeat(60));
console.log('  🚀 MICROSERVICES SYSTEM STARTING UP');
console.log('═'.repeat(60));
console.log('  All services will start on their respective ports.');
console.log('  The API Gateway (port 3000) is your single entry point.');
console.log('═'.repeat(60) + '\n');

// Load all services — each will start its own Express server
// They share the message bus instance from shared/messageBus.js
require('./user-service/index');
require('./product-service/index');
require('./order-service/index');
require('./payment-service/index');
require('./notification-service/index');

// Small delay before gateway to ensure services are ready
setTimeout(() => {
  require('./api-gateway/index');

  console.log('\n' + '═'.repeat(60));
  console.log('  ✅ ALL SERVICES RUNNING!');
  console.log('═'.repeat(60));
  console.log('');
  console.log('  🌐 API Gateway:         http://localhost:3000');
  console.log('  👤 User Service:        http://localhost:3001');
  console.log('  📦 Product Service:     http://localhost:3002');
  console.log('  🛒 Order Service:       http://localhost:3003');
  console.log('  💳 Payment Service:     http://localhost:3004');
  console.log('  🔔 Notification Svc:    http://localhost:3005');
  console.log('');
  console.log('  📖 Read EXPLANATION.md for full flow documentation');
  console.log('  🧪 Use test-api.sh to test all endpoints');
  console.log('═'.repeat(60) + '\n');
}, 500);
