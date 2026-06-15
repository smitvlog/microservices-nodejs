// shared/jwt.js
// Shared JWT utility — all services import this to verify/sign tokens
const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'microservices_super_secret_key_2024';

/**
 * Sign a payload and return a JWT token
 * @param {object} payload - Data to encode (e.g., { userId, email })
 * @param {string} expiresIn - Token expiry (default 24h)
 */
function signToken(payload, expiresIn = '24h') {
  return jwt.sign(payload, SECRET, { expiresIn });
}

/**
 * Verify a JWT token and return the decoded payload
 * Throws error if invalid or expired
 */
function verifyToken(token) {
  return jwt.verify(token, SECRET);
}

module.exports = { signToken, verifyToken, SECRET };
