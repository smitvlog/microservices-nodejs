// ============================================================
// PRODUCT SERVICE — index.js (Port 3002)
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

const app = express();
const PORT = process.env.PORT || 3002;

// ─── DATABASE SETUP ───────────────────────────────────────────
const DB_PATH = path.join(__dirname, 'data', 'products.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    description TEXT    DEFAULT '',
    price       REAL    NOT NULL,
    stock       INTEGER NOT NULL DEFAULT 0,
    category    TEXT    NOT NULL DEFAULT 'general',
    image_url   TEXT,
    created_at  TEXT    DEFAULT (datetime('now'))
  )
`);

// Seed sample products if empty
const count = db.prepare('SELECT COUNT(*) as c FROM products').get();
if (count.c === 0) {
  const ins = db.prepare(
    'INSERT INTO products (name, description, price, stock, category) VALUES (?, ?, ?, ?, ?)'
  );
  ins.run('MacBook Pro 16"',    'Apple M3 Pro chip, 18GB RAM',                    249900, 15,  'electronics');
  ins.run('Sony WH-1000XM5',   'Industry leading noise cancellation headphones',   29999, 50,  'electronics');
  ins.run('Nike Air Max 270',   'Running shoes with max air cushioning',             9999, 100, 'footwear');
  ins.run('Python Crash Course','Best-selling Python programming book',               599, 200, 'books');
  ins.run('Mechanical Keyboard','Cherry MX Blue switches, RGB backlit',              5499, 30,  'electronics');
  logger.info('ProductService', 'Seeded 5 sample products');
}

// ─── MIDDLEWARE ────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// ─── ROUTES ───────────────────────────────────────────────────

/** GET / — List all products with optional filters */
app.get('/', (req, res) => {
  const { category, minPrice, maxPrice, search } = req.query;
  let query = 'SELECT * FROM products WHERE 1=1';
  const params = [];

  if (category)  { query += ' AND category = ?';                    params.push(category); }
  if (minPrice)  { query += ' AND price >= ?';                      params.push(Number(minPrice)); }
  if (maxPrice)  { query += ' AND price <= ?';                      params.push(Number(maxPrice)); }
  if (search)    { query += ' AND (name LIKE ? OR description LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }

  query += ' ORDER BY created_at DESC';
  const products = db.prepare(query).all(...params);
  res.json({ products, total: products.length });
});

/** GET /:id — Single product (also called by Order Service to validate) */
app.get('/:id', (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  res.json({ product });
});

/** POST / — Create product */
app.post('/', (req, res) => {
  try {
    const { name, description, price, stock, category, image_url } = req.body;
    if (!name || price === undefined)
      return res.status(400).json({ error: 'name and price are required' });
    if (price < 0)
      return res.status(400).json({ error: 'Price cannot be negative' });

    const result = db.prepare(
      'INSERT INTO products (name, description, price, stock, category, image_url) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(name, description || '', price, stock || 0, category || 'general', image_url || null);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid);
    logger.info('ProductService', 'Product created', { id: result.lastInsertRowid, name });
    res.status(201).json({ message: 'Product created', product });
  } catch (err) {
    logger.error('ProductService', 'Create error', { error: err.message });
    res.status(500).json({ error: 'Failed to create product' });
  }
});

/**
 * PATCH /:id/stock — Update stock
 * Called by Order Service after order is placed (+ve = add, -ve = reduce)
 */
app.patch('/:id/stock', (req, res) => {
  try {
    const { quantity } = req.body;
    if (quantity === undefined)
      return res.status(400).json({ error: 'quantity is required' });

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const newStock = product.stock + Number(quantity);
    if (newStock < 0)
      return res.status(400).json({ error: 'Insufficient stock', available: product.stock });

    db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(newStock, req.params.id);
    logger.info('ProductService', 'Stock updated', { id: req.params.id, change: quantity, newStock });
    res.json({ message: 'Stock updated', productId: req.params.id, newStock });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update stock' });
  }
});

/** DELETE /:id */
app.delete('/:id', (req, res) => {
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  logger.info('ProductService', 'Product deleted', { id: req.params.id });
  res.json({ message: 'Product deleted' });
});

app.get('/health', (req, res) => {
  res.json({ status: 'OK', service: 'product-service', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  logger.info('ProductService', `Running on http://localhost:${PORT}`);
  console.log(`\n📦 Product Service running on http://localhost:${PORT}`);
});
