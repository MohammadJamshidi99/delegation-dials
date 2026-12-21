#!/usr/bin/env node
/**
 * Creates a small demo project with git history from two authors, so the
 * delegation dial has something to react to:
 *
 *   src/utils/format.js          written by YOU, with tests      -> high familiarity, low risk
 *   src/auth/passwordPolicy.js   written by YOU, no tests        -> familiar but risky (auth)
 *   src/auth/session.js          written by a colleague, no tests -> unfamiliar and risky
 *   src/billing/invoice.js       written by a colleague, no tests -> unfamiliar, sensitive path
 *   src/orders/cart.js           written by a colleague, with tests -> unfamiliar, low risk
 *
 * Usage:  node scripts/create-demo-workspace.js <target-folder>
 * Uses your global git identity for "your" commits. Only needs git and Node.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const target = path.resolve(process.argv[2] || path.join('..', 'dd-demo'));
if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
  console.error(`Folder is not empty: ${target}`);
  process.exit(1);
}
fs.mkdirSync(target, { recursive: true });

const git = (args, extra = []) => execFileSync('git', [...extra, ...args], { cwd: target, stdio: 'pipe' }).toString().trim();
const write = (rel, content) => {
  const file = path.join(target, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content.trimStart());
};

git(['init', '-q']);
let me;
try {
  me = git(['config', 'user.email']);
} catch {
  me = '';
}
if (!me) {
  console.error('No git identity found. Run first:\n  git config --global user.name "Your Name"\n  git config --global user.email "you@example.com"');
  process.exit(1);
}
const colleague = ['-c', 'user.name=Alex Colleague', '-c', 'user.email=alex.colleague@example.com'];
const commit = (msg, who = []) => {
  git(['add', '-A']);
  git(['commit', '-q', '-m', msg], who);
};

// --- Colleague: older parts of the codebase ---------------------------------
write('package.json', `
{
  "name": "dd-demo-shop",
  "version": "1.0.0",
  "private": true,
  "scripts": { "test": "node --test" }
}
`);
write('src/auth/session.js', `
const crypto = require('crypto');

const sessions = new Map();
const SESSION_TTL_MS = 30 * 60 * 1000;

function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { userId, createdAt: Date.now() });
  return token;
}

function getSession(token) {
  const s = sessions.get(token);
  if (!s) return null;
  // NOTE: expiry is checked against creation time, not last activity
  if (Date.now() - s.createdAt > SESSION_TTL_MS) {
    sessions.delete(token);
    return null;
  }
  return s;
}

function destroySession(token) {
  sessions.delete(token);
}

module.exports = { createSession, getSession, destroySession, SESSION_TTL_MS };
`);
write('src/billing/invoice.js', `
const VAT_RATE = 0.19;

function invoiceTotal(items, discountPercent = 0) {
  const net = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const discounted = net * (1 - discountPercent / 100);
  const gross = discounted * (1 + VAT_RATE);
  return Math.round(gross * 100) / 100;
}

module.exports = { invoiceTotal, VAT_RATE };
`);
write('src/orders/cart.js', `
class Cart {
  constructor() {
    this.items = [];
  }

  add(sku, price, qty = 1) {
    const existing = this.items.find((i) => i.sku === sku);
    if (existing) existing.qty += qty;
    else this.items.push({ sku, price, qty });
  }

  remove(sku) {
    this.items = this.items.filter((i) => i.sku !== sku);
  }

  count() {
    return this.items.reduce((n, i) => n + i.qty, 0);
  }
}

module.exports = { Cart };
`);
write('src/orders/cart.test.js', `
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Cart } = require('./cart');

test('adding the same item twice increases quantity', () => {
  const c = new Cart();
  c.add('A', 10);
  c.add('A', 10, 2);
  assert.equal(c.count(), 3);
});
`);
commit('Initial shop backend: sessions, billing, cart', colleague);

// --- You: your own recent work ----------------------------------------------
write('src/utils/format.js', `
function formatPrice(amount, currency = 'EUR') {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency }).format(amount);
}

function slugify(text) {
  return text.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

module.exports = { formatPrice, slugify };
`);
write('src/utils/format.test.js', `
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slugify } = require('./format');

test('slugify makes URL-safe slugs', () => {
  assert.equal(slugify('  Hello World! '), 'hello-world');
});
`);
commit('Add formatting helpers');

write('src/utils/format.js', fs.readFileSync(path.join(target, 'src/utils/format.js'), 'utf8') .replace(
  "module.exports = { formatPrice, slugify };",
  `function truncate(text, max = 80) {
  return text.length <= max ? text : text.slice(0, max - 1) + '…';
}

module.exports = { formatPrice, slugify, truncate };`,
));
commit('Add truncate helper');

write('src/auth/passwordPolicy.js', `
const MIN_LENGTH = 10;

function checkPassword(password) {
  const problems = [];
  if (password.length < MIN_LENGTH) problems.push(\`at least \${MIN_LENGTH} characters\`);
  if (!/[0-9]/.test(password)) problems.push('a digit');
  if (!/[A-Z]/.test(password)) problems.push('an uppercase letter');
  return { ok: problems.length === 0, problems };
}

module.exports = { checkPassword, MIN_LENGTH };
`);
commit('Add password policy');

console.log(`Demo workspace created at ${target}

Files and what the dial should roughly do:
  src/utils/format.js         yours, tested           -> level 2 (edits with review)
  src/auth/passwordPolicy.js  yours, auth, no tests   -> level 2 + plan first (medium risk)
  src/auth/session.js         colleague's, auth       -> level 0 (suggest only)
  src/billing/invoice.js      colleague's, billing    -> level 0 (suggest only)
  src/orders/cart.js          colleague's, tested     -> level 0 (suggest only)

  Tip: tasks with words like "token", "delete" or "migrate" raise risk further.
  Use the override (click the dial) to show level 3.

Open this folder in the Extension Development Host window (after pressing F5).
Note: time spent in a file also raises familiarity, so levels drift up as you work.`);
