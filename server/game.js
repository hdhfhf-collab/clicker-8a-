const CHARACTERS = {
  // --- COMMON (Обычные) ---
  musk:    { name: 'Илон Маск',      img: 'musk.jpg', rarity: 'common',    sellPrice: 20,  income: 2 },
  bezos:   { name: 'Джефф Безос',    img: 'bezos.jpg', rarity: 'common',    sellPrice: 30,  income: 3 },
  gates:   { name: 'Билл Гейтс',     img: 'gates.jpg', rarity: 'common',    sellPrice: 45,  income: 5 },
  jobs:    { name: 'Стив Джобс',     img: 'jobs.jpg', rarity: 'common',    sellPrice: 60,  income: 8 },
  
  // --- RARE (Редкие) ---
  dicaprio:{ name: 'Лео ДиКаприо',   img: 'dicaprio.jpg', rarity: 'rare',      sellPrice: 250,  income: 60 },
  jackson: { name: 'Майкл Джексон',  img: 'jackson.jpg', rarity: 'rare',      sellPrice: 350,  income: 80 },
  rock:    { name: 'Дуэйн Скала',    img: 'rock.jpg', rarity: 'rare',      sellPrice: 450,  income: 100 },
  mrbeast: { name: 'Мистер Бист',    img: 'mrbeast.jpg', rarity: 'rare',      sellPrice: 600,  income: 130 },
  
  // --- EPIC (Эпические) ---
  jordan:  { name: 'Майкл Джордан',  img: 'jordan.jpg', rarity: 'epic',      sellPrice: 3000, income: 1000 },
  messi:   { name: 'Лионель Месси',  img: 'messi.jpg', rarity: 'epic',      sellPrice: 5500, income: 1800 },
  
  // --- LEGENDARY (Легендарные) ---
  ronaldo: { name: 'Криштиану Роналду', img: 'ronaldo.jpg', rarity: 'legendary', sellPrice: 40000, income: 15000 },
  
  // --- MYTHIC (Мифические) ---
  trump:   { name: 'Дональд Трамп',  img: 'trump.jpg', rarity: 'mythic',    sellPrice: 200000, income: 100000 }
};

const RARITY_NAMES = { common: 'Обычный', rare: 'Редкий', epic: 'Эпический', legendary: 'Легендарный', mythic: 'Мифический' };
const RARITY_COLORS = { common: '#888', rare: '#3b82f6', epic: '#a855f7', legendary: '#f59e0b', mythic: '#ef4444' };

const CASES = {
  bronze: { name: 'Бронзовый кейс', emoji: '📦', price: 1500, chances: { common: 85, rare: 13, epic: 1.5, legendary: 0.4, mythic: 0.1 } },
  silver: { name: 'Серебряный кейс', emoji: '🎁', price: 6000, chances: { common: 50, rare: 40, epic: 8, legendary: 1.8, mythic: 0.2 } },
  gold:   { name: 'Золотой кейс', emoji: '💎', price: 30000, chances: { common: 15, rare: 35, epic: 35, legendary: 12, mythic: 3 } },
  mythic: { name: 'Мифический кейс', emoji: '🌟', price: 200000, chances: { common: 0, rare: 20, epic: 40, legendary: 30, mythic: 10 } }
};

const UPGRADES = {
  tap_power: { name: 'Сила тапа', emoji: '👆', desc: '+1 монета за тап', basePrice: 2000, priceGrowth: 1.6, maxLevel: 50, effect: (lvl) => ({ tapPower: 1 + lvl }) },
  auto_tap: { name: 'Автоклик', emoji: '⚙️', desc: '+1 монета/сек', basePrice: 5000, priceGrowth: 1.7, maxLevel: 30, effect: (lvl) => ({ autoTap: lvl }) },
  luck: { name: 'Удача', emoji: '🍀', desc: '+2% к шансу редких', basePrice: 15000, priceGrowth: 2.0, maxLevel: 10, effect: (lvl) => ({ luck: lvl * 2 }) },
  multiplier: { name: 'Множитель', emoji: '✨', desc: '+10% ко всем монетам', basePrice: 25000, priceGrowth: 2.2, maxLevel: 20, effect: (lvl) => ({ multiplier: 1 + lvl * 0.1 }) }
};

const COLLECTIONS = {
  common:    { name: 'Обычные', emoji: '🥉', bonus: 20000, requires: ['musk','bezos','gates','jobs'] },
  rare:      { name: 'Редкие', emoji: '🥈', bonus: 100000, requires: ['dicaprio','jackson','rock','mrbeast'] },
  epic:      { name: 'Эпические', emoji: '🥇', bonus: 500000, requires: ['jordan','messi'] },
  legendary: { name: 'Легендарные', emoji: '🏆', bonus: 2000000, requires: ['ronaldo'] },
  mythic:    { name: 'Мифические', emoji: '💫', bonus: 10000000, requires: ['trump'] }
};

function upgradePrice(id, currentLevel) {
  const u = UPGRADES[id];
  if (!u) return 0;
  return Math.floor(u.basePrice * Math.pow(u.priceGrowth, currentLevel - 1));
}

function checkCollections(userId, invCharIds) {
  const owned = new Set(invCharIds);
  const completed = [];
  for (const [rarity, col] of Object.entries(COLLECTIONS)) {
    if (col.requires.every(c => owned.has(c))) completed.push(rarity);
  }
  return completed;
}

function rollRarity(chances, luckPercent = 0) {
  const adj = { ...chances };
  if (luckPercent > 0 && adj.common > 0) {
    const boost = Math.min(luckPercent, adj.common);
    adj.common -= boost; adj.rare += boost * 0.6; adj.epic += boost * 0.3; adj.legendary += boost * 0.1;
  }
  const roll = Math.random() * 100;
  let acc = 0;
  for (const [rarity, chance] of Object.entries(adj)) {
    acc += chance;
    if (roll < acc) return rarity;
  }
  return 'common';
}

function getRandomCharacterByRarity(rarity) {
  const pool = Object.entries(CHARACTERS).filter(([, c]) => c.rarity === rarity).map(([id]) => id);
  if (pool.length === 0) return 'musk';
  return pool[Math.floor(Math.random() * pool.length)];
}

function openCase(caseId, luckPercent = 0) {
  const box = CASES[caseId];
  if (!box) throw new Error('Unknown case');
  const rarity = rollRarity(box.chances, luckPercent);
  const characterId = getRandomCharacterByRarity(rarity);
  return { characterId, character: CHARACTERS[characterId], rarity };
}

module.exports = {
  CHARACTERS, CASES, UPGRADES, COLLECTIONS, RARITY_NAMES, RARITY_COLORS,
  openCase, upgradePrice, checkCollections
};