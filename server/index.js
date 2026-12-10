require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const {
  getUser, addCoins, spendCoins, addCharacter, getInventory,
  removeCharacter, getUpgrades, setUpgradeLevel, getLeaderboard,
  getUserRank, db, hasUsedPromo, markPromoUsed
} = require('./db');
const {
  CHARACTERS, CASES, UPGRADES, COLLECTIONS,
  RARITY_NAMES, RARITY_COLORS,
  openCase, upgradePrice, checkCollections
} = require('./game');
const { redeemPromo } = require('./promocodes');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../webapp')));

// === АВТОРИЗАЦИЯ ДЛЯ БРАУЗЕРА (без Telegram) ===
function auth(req, res, next) {
  try {
    const initData = req.headers['x-init-data'];
    if (!initData || initData === 'undefined' || initData === '') {
      req.tgUser = { id: 111111, username: 'Tester' };
      return next();
    }
    const params = new URLSearchParams(initData);
    req.tgUser = JSON.parse(params.get('user'));
    next();
  } catch (e) { 
    req.tgUser = { id: 111111, username: 'Tester' };
    next();
  }
}

const canTap = () => true;
const canOpenCase = () => true;

function getUserBonuses(userId) {
  const levels = getUpgrades(userId);
  const bonuses = { tapPower: 1, autoTap: 0, luck: 0, multiplier: 1 };
  for (const [id, lvl] of Object.entries(levels)) {
    const u = UPGRADES[id];
    if (!u) continue;
    const eff = u.effect(lvl);
    if (eff.tapPower) bonuses.tapPower = eff.tapPower;
    if (eff.autoTap) bonuses.autoTap = eff.autoTap;
    if (eff.luck) bonuses.luck = eff.luck;
    if (eff.multiplier) bonuses.multiplier = eff.multiplier;
  }
  return bonuses;
}

// === ПАССИВНЫЙ ДОХОД (АПГРЕЙДЫ + ПЕРСОНАЖИ) ===
function applyAutoTap(user) {
  const now = Date.now();
  const last = user.last_sync || now;
  const seconds = Math.floor((now - last) / 1000);
  if (seconds <= 0) return 0;

  const bonuses = getUserBonuses(user.id);
  
  // 1. Доход от апгрейда "Автоклик" (в секунду)
  let incomePerMinute = bonuses.autoTap * 60; 

  // 2. Доход от персонажей (он указан В МИНУТУ в game.js)
  const inv = getInventory(user.id);
  for (const item of inv) {
    const ch = CHARACTERS[item.character_id];
    if (ch && ch.income) {
      incomePerMinute += ch.income;
    }
  }

  if (incomePerMinute <= 0) {
    db.prepare('UPDATE users SET last_sync = ? WHERE id = ?').run(now, user.id);
    return 0;
  }

  // Переводим общий доход в минуту обратно в доход в секунду
  const incomePerSecond = incomePerMinute / 60;
  
  // Начисляем монеты
  const gain = Math.floor(seconds * incomePerSecond * bonuses.multiplier);
  
  if (gain > 0) {
    db.prepare('UPDATE users SET coins = coins + ?, last_sync = ? WHERE id = ?')
      .run(gain, now, user.id);
  } else {
    db.prepare('UPDATE users SET last_sync = ? WHERE id = ?').run(now, user.id);
  }
  return gain;
}

// --- ROUTES ---

app.get('/api/me', auth, (req, res) => {
  try {
    const refId = req.query.ref ? parseInt(req.query.ref) : null;
    const user = getUser(req.tgUser.id, req.tgUser.username, refId);
    
    // Начисляем пассивный доход перед отправкой
    const autoGain = applyAutoTap(user);
    
    const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    const inventory = getInventory(user.id);
    const bonus = getUserBonuses(user.id);

    let completed = [];
    try {
      completed = checkCollections(user.id, inventory.map(i => i.character_id));
      for (const rarity of completed) {
        if (!db.prepare('SELECT 1 FROM claimed_collections WHERE user_id=? AND rarity=?').get(user.id, rarity)) {
          db.prepare('INSERT OR IGNORE INTO claimed_collections (user_id, rarity) VALUES (?,?)').run(user.id, rarity);
          addCoins(user.id, COLLECTIONS[rarity].bonus);
        }
      }
    } catch (err) { console.log('Ошибка коллекций:', err); }

    res.json({
      user: {
        id: fresh.id, username: fresh.username, coins: fresh.coins,
        totalTaps: fresh.total_taps, tapPower: bonus.tapPower,
        multiplier: bonus.multiplier, autoTap: bonus.autoTap, luck: bonus.luck,
        dailyStreak: fresh.daily_streak, lastDaily: fresh.last_daily,
        refCount: fresh.ref_count, rank: getUserRank(fresh.id)
      },
      autoGain: Math.floor(autoGain),
      inventory: inventory.map(i => {
        const ch = CHARACTERS[i.character_id] || { name: 'Неизвестно', emoji: '❓', sellPrice: 10, income: 0 };
        return { invId: i.id, ...ch, rarity: i.rarity || 'common', obtainedAt: i.obtained_at };
      }),
      cases: Object.entries(CASES).map(([id, c]) => ({ id, ...c })),
      upgrades: Object.entries(UPGRADES).map(([id, u]) => {
        const lvl = getUpgrades(fresh.id)[id] || 0;
        return { id, name: u.name, emoji: u.emoji, desc: u.desc, level: lvl, maxLevel: u.maxLevel, nextPrice: lvl < u.maxLevel ? upgradePrice(id, lvl + 1) : null };
      }),
      collections: Object.entries(COLLECTIONS).map(([rarity, c]) => ({ rarity, ...c, completed: completed.includes(rarity) }))
    });
  } catch (err) {
    console.error("КРИТИЧЕСКАЯ ОШИБКА:", err);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.post('/api/tap', auth, (req, res) => {
  const { count = 1 } = req.body;
  const user = getUser(req.tgUser.id, req.tgUser.username);
  const bonuses = getUserBonuses(user.id);
  const gain = Math.floor(count * bonuses.tapPower * bonuses.multiplier);
  db.prepare(`UPDATE users SET coins = coins + ?, total_taps = total_taps + ?, last_tap_time = ? WHERE id = ?`)
    .run(gain, count, Date.now(), user.id);
  const fresh = db.prepare('SELECT coins, total_taps FROM users WHERE id = ?').get(user.id);
  res.json({ coins: fresh.coins, totalTaps: fresh.total_taps, gain });
});

app.post('/api/case/open', auth, (req, res) => {
  const { caseId } = req.body;
  const box = CASES[caseId];
  if (!box) return res.status(400).json({ error: 'Unknown case' });
  const user = getUser(req.tgUser.id, req.tgUser.username);
  const bonuses = getUserBonuses(user.id);
  const newBalance = spendCoins(user.id, box.price);
  if (newBalance === null) return res.status(400).json({ error: 'Недостаточно монет' });

  const result = openCase(caseId, bonuses.luck);
  addCharacter(user.id, result.characterId, result.rarity);
  res.json({ ...result, coins: newBalance });
});

app.post('/api/upgrade/buy', auth, (req, res) => {
  const { upgradeId } = req.body;
  const u = UPGRADES[upgradeId];
  if (!u) return res.status(400).json({ error: 'Unknown upgrade' });
  const user = getUser(req.tgUser.id, req.tgUser.username);
  const levels = getUpgrades(user.id);
  const current = levels[upgradeId] || 0;
  if (current >= u.maxLevel) return res.status(400).json({ error: 'Max level' });
  const price = upgradePrice(upgradeId, current + 1);
  const newBalance = spendCoins(user.id, price);
  if (newBalance === null) return res.status(400).json({ error: 'Недостаточно монет' });
  setUpgradeLevel(user.id, upgradeId, current + 1);
  res.json({ ok: true, coins: newBalance, newLevel: current + 1 });
});

app.post('/api/sell', auth, (req, res) => {
  const invId = parseInt(req.body.invId); 
  const user = getUser(req.tgUser.id, req.tgUser.username);
  const inv = getInventory(user.id).find(i => i.id === invId);
  if (!inv) return res.status(404).json({ error: 'Персонаж не найден' });

  const ch = CHARACTERS[inv.character_id];
  if (!ch) {
    removeCharacter(invId, user.id);
    const newBalance = addCoins(user.id, 10);
    return res.json({ ok: true, coins: newBalance, sold: 10 });
  }

  const price = ch.sellPrice;
  removeCharacter(invId, user.id);
  const newBalance = addCoins(user.id, price);
  res.json({ ok: true, coins: newBalance, sold: price });
});

// === АПГРЕЙДЕР ===
app.post('/api/upgrade-character', auth, (req, res) => {
  const { invId, targetName, chance } = req.body;
  const user = getUser(req.tgUser.id, req.tgUser.username);
  
  const inv = getInventory(user.id).find(i => i.id === parseInt(invId));
  if (!inv) return res.status(404).json({ error: 'Персонаж не найден' });

  const currentChar = CHARACTERS[inv.character_id];
  const targetCharId = Object.keys(CHARACTERS).find(id => CHARACTERS[id].name === targetName);
  const targetChar = CHARACTERS[targetCharId];

  if (!currentChar || !targetChar) return res.status(400).json({ error: 'Ошибка персонажей' });

  const currentPrice = currentChar.sellPrice;
  const targetPrice = targetChar.sellPrice;

  if (currentPrice >= targetPrice) {
    return res.status(400).json({ error: 'Целевой персонаж должен быть дороже текущего' });
  }

  const maxChance = Math.max(1, Math.min(95, Math.floor((currentPrice / targetPrice) * 100)));
  let winChance = chance ? Math.min(chance, maxChance) : maxChance;
  if (winChance < 1) winChance = 1;

  removeCharacter(inv.id, user.id);

  const roll = Math.floor(Math.random() * 100) + 1;
  const isSuccess = roll <= winChance;

  if (isSuccess) {
    addCharacter(user.id, targetCharId, targetChar.rarity);
    res.json({ success: true, roll, winChance, character: targetChar, rarity: targetChar.rarity });
  } else {
    res.json({ success: false, roll, winChance });
  }
});

app.post('/api/daily', auth, (req, res) => {
  const user = getUser(req.tgUser.id, req.tgUser.username);
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const sinceLast = now - user.last_daily;
  if (sinceLast < day) return res.status(400).json({ error: 'Not ready', nextIn: day - sinceLast });
  let streak = user.daily_streak;
  if (sinceLast > 2 * day) streak = 0;
  streak += 1;
  const reward = 500 * Math.min(streak, 7);
  db.prepare('UPDATE users SET coins = coins + ?, daily_streak = ?, last_daily = ? WHERE id = ?')
    .run(reward, streak, now, user.id);
  const fresh = db.prepare('SELECT coins FROM users WHERE id = ?').get(user.id);
  res.json({ ok: true, reward, streak, coins: fresh.coins });
});

app.post('/api/promo', auth, (req, res) => {
  const { code } = req.body;
  const result = redeemPromo(req.tgUser.id, code);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.get('/api/leaderboard', auth, (req, res) => {
  const top = getLeaderboard(50);
  const myRank = getUserRank(req.tgUser.id);
  res.json({ top, myRank, myId: req.tgUser.id });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server on ${PORT}`));