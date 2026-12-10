const Database = require('better-sqlite3');
const db = new Database('game.db');

db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT,
  coins INTEGER DEFAULT 0,
  total_taps INTEGER DEFAULT 0,
  tap_power INTEGER DEFAULT 1,
  multiplier INTEGER DEFAULT 1,
  last_daily INTEGER DEFAULT 0,
  daily_streak INTEGER DEFAULT 0,
  referrer_id INTEGER DEFAULT NULL,
  ref_count INTEGER DEFAULT 0,
  last_tap_time INTEGER DEFAULT 0,
  last_sync INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  character_id TEXT,
  rarity TEXT DEFAULT 'common',
  obtained_at INTEGER
);

CREATE TABLE IF NOT EXISTS upgrades (
  user_id INTEGER,
  upgrade_id TEXT,
  level INTEGER DEFAULT 1,
  PRIMARY KEY(user_id, upgrade_id)
);

CREATE TABLE IF NOT EXISTS promo_used (
  user_id INTEGER,
  code TEXT,
  used_at INTEGER,
  PRIMARY KEY(user_id, code)
);

CREATE TABLE IF NOT EXISTS claimed_collections (
  user_id INTEGER, 
  rarity TEXT, 
  PRIMARY KEY(user_id, rarity)
);
`);

function getUser(id, username, referrerId = null) {
  let user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) {
    db.prepare(`INSERT INTO users (id, username, referrer_id, last_sync) VALUES (?, ?, ?, ?)`)
      .run(id, username, referrerId, Date.now());
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }
  return user;
}

function addCoins(userId, amount) {
  db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(amount, userId);
  return db.prepare('SELECT coins FROM users WHERE id = ?').get(userId).coins;
}

function spendCoins(userId, amount) {
  const user = db.prepare('SELECT coins FROM users WHERE id = ?').get(userId);
  if (!user || user.coins < amount) return null;
  db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(amount, userId);
  return user.coins - amount;
}

function addCharacter(userId, characterId, rarity) {
  db.prepare('INSERT INTO inventory (user_id, character_id, rarity, obtained_at) VALUES (?, ?, ?, ?)')
    .run(userId, characterId, rarity, Date.now());
}

function getInventory(userId) {
  return db.prepare('SELECT id, character_id, rarity, obtained_at FROM inventory WHERE user_id = ? ORDER BY id DESC')
    .all(userId);
}

function removeCharacter(invId, userId) {
  const row = db.prepare('SELECT * FROM inventory WHERE id = ? AND user_id = ?').get(invId, userId);
  if (!row) return false;
  db.prepare('DELETE FROM inventory WHERE id = ?').run(invId);
  return true;
}

function getUpgrades(userId) {
  const rows = db.prepare('SELECT upgrade_id, level FROM upgrades WHERE user_id = ?').all(userId);
  const map = {};
  for (const r of rows) map[r.upgrade_id] = r.level;
  return map;
}

function setUpgradeLevel(userId, upgradeId, level) {
  const exists = db.prepare('SELECT 1 FROM upgrades WHERE user_id = ? AND upgrade_id = ?').get(userId, upgradeId);
  if (exists) {
    db.prepare('UPDATE upgrades SET level = ? WHERE user_id = ? AND upgrade_id = ?').run(level, userId, upgradeId);
  } else {
    db.prepare('INSERT INTO upgrades (user_id, upgrade_id, level) VALUES (?, ?, ?)').run(userId, upgradeId, level);
  }
}

function getLeaderboard(limit = 50) {
  return db.prepare('SELECT id, username, coins, ref_count FROM users ORDER BY coins DESC LIMIT ?').all(limit);
}

function getUserRank(userId) {
  const row = db.prepare('SELECT coins FROM users WHERE id = ?').get(userId);
  if (!row) return null;
  const rank = db.prepare('SELECT COUNT(*) as c FROM users WHERE coins > ?').get(row.coins).c;
  return rank + 1;
}

function hasUsedPromo(userId, code) {
  return !!db.prepare('SELECT 1 FROM promo_used WHERE user_id = ? AND code = ?').get(userId, code);
}

function markPromoUsed(userId, code) {
  db.prepare('INSERT INTO promo_used (user_id, code, used_at) VALUES (?, ?, ?)').run(userId, code, Date.now());
}

module.exports = {
  db, getUser, addCoins, spendCoins, addCharacter, getInventory,
  removeCharacter, getUpgrades, setUpgradeLevel, getLeaderboard,
  getUserRank, hasUsedPromo, markPromoUsed
};