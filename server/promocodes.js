const { hasUsedPromo, markPromoUsed, addCoins } = require('./db');

// Формат: код -> { coins, uses, description }
const PROMOS = {
  'WELCOME':   { coins: 500,  uses: Infinity, description: 'Приветственный бонус' },
  'START2024': { coins: 1000, uses: 10000,    description: 'Старт игры' },
  'TELEGRAM':  { coins: 750,  uses: 50000,    description: 'Для подписчиков' },
  'BOOST':     { coins: 2500, uses: 1000,     description: 'Буст на старт' },
  'LEGENDARY': { coins: 5000, uses: 100,      description: 'Только для избранных' },
};

// Счётчик глобальных использований
const globalUses = new Map();

function redeemPromo(userId, code) {
  code = String(code || '').toUpperCase().trim();
  const promo = PROMOS[code];
  if (!promo) return { ok: false, error: 'Промокод не найден' };

  const used = globalUses.get(code) || 0;
  if (used >= promo.uses) return { ok: false, error: 'Промокод исчерпан' };

  if (hasUsedPromo(userId, code)) {
    return { ok: false, error: 'Ты уже использовал этот промокод' };
  }

  markPromoUsed(userId, code);
  globalUses.set(code, used + 1);
  const balance = addCoins(userId, promo.coins);
  return { ok: true, coins: promo.coins, balance };
}

module.exports = { redeemPromo };