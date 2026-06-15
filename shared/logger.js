// shared/logger.js
// Simple structured logger used by all services
// In production, you'd replace this with Winston or Pino

const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function timestamp() {
  return new Date().toISOString();
}

const logger = {
  info: (service, msg, data = '') => {
    console.log(`${colors.cyan}[${timestamp()}]${colors.reset} ${colors.green}[${service}]${colors.reset} INFO: ${msg}`, data ? JSON.stringify(data) : '');
  },
  warn: (service, msg, data = '') => {
    console.log(`${colors.cyan}[${timestamp()}]${colors.reset} ${colors.yellow}[${service}]${colors.reset} WARN: ${msg}`, data ? JSON.stringify(data) : '');
  },
  error: (service, msg, data = '') => {
    console.log(`${colors.cyan}[${timestamp()}]${colors.reset} ${colors.red}[${service}]${colors.reset} ERROR: ${msg}`, data ? JSON.stringify(data) : '');
  },
  event: (service, event, data = '') => {
    console.log(`${colors.cyan}[${timestamp()}]${colors.reset} ${colors.blue}[${service}]${colors.reset} EVENT(${event}): `, data ? JSON.stringify(data) : '');
  },
};

module.exports = logger;
