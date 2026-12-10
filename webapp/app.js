const headers = { 'Content-Type': 'application/json' };

let state = {
  user: { coins: 0, totalTaps: 0, tapPower: 1, multiplier: 1, autoTap: 0, luck: 0 },
  inventory: [], cases: [], upgrades: [], collections: []
};
let pendingTaps = 0;
let syncing = false;
let isOpeningCase = false; 
let selectedUpgradeChar = null;
let selectedChance = 50;
let selectedTarget = null; 

// --- ЗВУКОВОЙ ДВИЖОК ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playSound(type) {
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  osc.connect(gainNode); gainNode.connect(audioCtx.destination);
  const now = audioCtx.currentTime;
  if (type === 'click') { osc.type='sine'; osc.frequency.setValueAtTime(800, now); osc.frequency.exponentialRampToValueAtTime(300, now+0.1); gainNode.gain.setValueAtTime(0.3, now); gainNode.gain.exponentialRampToValueAtTime(0.01, now+0.1); osc.start(now); osc.stop(now+0.1); }
  else if (type === 'buy') { osc.type='triangle'; osc.frequency.setValueAtTime(400, now); osc.frequency.setValueAtTime(600, now+0.1); osc.frequency.setValueAtTime(800, now+0.2); gainNode.gain.setValueAtTime(0.2, now); gainNode.gain.linearRampToValueAtTime(0.2, now+0.2); gainNode.gain.exponentialRampToValueAtTime(0.01, now+0.3); osc.start(now); osc.stop(now+0.3); }
  else if (type === 'spin') { osc.type='sawtooth'; osc.frequency.setValueAtTime(100, now); osc.frequency.linearRampToValueAtTime(50, now+3); gainNode.gain.setValueAtTime(0.1, now); gainNode.gain.linearRampToValueAtTime(0.01, now+3); osc.start(now); osc.stop(now+3); }
  else if (type === 'win_rare') { osc.type='square'; osc.frequency.setValueAtTime(440, now); osc.frequency.setValueAtTime(554, now+0.1); osc.frequency.setValueAtTime(659, now+0.2); gainNode.gain.setValueAtTime(0.15, now); gainNode.gain.exponentialRampToValueAtTime(0.01, now+0.4); osc.start(now); osc.stop(now+0.4); }
  else if (type === 'win_legendary') { osc.type='triangle'; osc.frequency.setValueAtTime(523, now); osc.frequency.setValueAtTime(659, now+0.15); osc.frequency.setValueAtTime(783, now+0.3); osc.frequency.setValueAtTime(1046, now+0.45); gainNode.gain.setValueAtTime(0.2, now); gainNode.gain.linearRampToValueAtTime(0.2, now+0.45); gainNode.gain.exponentialRampToValueAtTime(0.01, now+0.8); osc.start(now); osc.stop(now+0.8); }
}

async function api(path, method = 'GET', body) {
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Error'), { data });
  return data;
}

function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

function closeModals() {
  const modal = document.getElementById('caseModal');
  if (modal) {
    modal.classList.remove('active');
    modal.innerHTML = `
      <div class="modal-content csgo-modal">
        <div class="roulette-container">
          <div class="roulette-pointer"></div>
          <div class="roulette-strip" id="rouletteStrip"></div>
        </div>
        <div id="caseResultCard" style="display: none;"></div>
        <button id="closeModal" style="display: none;">Забрать</button>
      </div>
    `;
  }
}

async function loadMe() {
  try {
    const data = await api('/api/me');
    state.user = data.user; state.inventory = data.inventory; state.cases = data.cases; state.upgrades = data.upgrades; state.collections = data.collections;
    if (data.autoGain > 0) toast(`💤 Пассивный доход: +${data.autoGain.toLocaleString('ru-RU')} монет`);
    render();
  } catch (e) { console.error('Ошибка загрузки:', e); }
}

function render() {
  const coinsEl = document.getElementById('coins');
  if (coinsEl) coinsEl.textContent = Math.floor(state.user.coins).toLocaleString('ru-RU');
  const tapsEl = document.getElementById('totalTaps');
  if (tapsEl) tapsEl.textContent = state.user.totalTaps;
  const powerEl = document.getElementById('tapPower');
  if (powerEl) powerEl.textContent = state.user.tapPower;
  
  let totalIncomePerMin = (state.user.autoTap || 0) * 60;
  state.inventory.forEach(i => { totalIncomePerMin += (i.income || 0); });
  totalIncomePerMin = totalIncomePerMin * (state.user.multiplier || 1);
  const autoEl = document.getElementById('autoTap');
  if (autoEl) autoEl.textContent = Math.floor(totalIncomePerMin);

  renderCases(); renderUpgrades(); renderInventory(); renderUpgrader(); renderCollections(); renderProfile();
}

function renderCases() {
  const grid = document.getElementById('casesGrid');
  if (!grid) return;
  grid.innerHTML = state.cases.map(c => {
    const canAfford = state.user.coins >= c.price;
    return `
    <div class="case-card" style="${!canAfford ? 'opacity: 0.6;' : ''}">
      <div class="case-emoji">${c.emoji}</div>
      <div class="case-name">${c.name}</div>
      <div class="case-price">💰 ${c.price.toLocaleString('ru-RU')}</div>
      <button class="case-btn" data-case="${c.id}" ${!canAfford ? 'disabled' : ''}>Открыть</button>
    </div>
  `}).join('');
  grid.querySelectorAll('.case-btn').forEach(b => b.addEventListener('click', () => openCase(b.dataset.case)));
}

function renderUpgrades() {
  const grid = document.getElementById('upgradesGrid');
  if (!grid) return;
  grid.innerHTML = state.upgrades.map(u => {
    const canAfford = u.nextPrice && state.user.coins >= u.nextPrice;
    return `
    <div class="upgrade-card">
      <div class="upg-emoji">${u.emoji}</div>
      <div class="upg-name">${u.name} <span style="color:#ffd700">Lv.${u.level}</span></div>
      <div class="upg-desc">${u.desc}</div>
      <button class="case-btn" data-upg="${u.id}" ${!canAfford ? 'disabled' : ''}>
        ${u.nextPrice ? `💰 ${u.nextPrice.toLocaleString('ru-RU')}` : 'MAX'}
      </button>
    </div>
  `}).join('');
  grid.querySelectorAll('button[data-upg]').forEach(b => b.addEventListener('click', () => buyUpgrade(b.dataset.upg)));
}

function renderInventory() {
  const grid = document.getElementById('inventoryGrid');
  if (!grid) return;
  if (state.inventory.length === 0) { grid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:#666;">Пусто. Открой кейс!</p>'; return; }
  grid.innerHTML = state.inventory.map(i => `
    <div class="inv-card rarity-${i.rarity}" data-inv="${i.invId}">
      <div class="emoji" style="border-radius:50%; overflow:hidden; width:45px; height:45px; margin: 0 auto;">
        <img src="${i.img || i.emoji}" style="width:100%; height:100%; object-fit:cover;">
      </div>
      <div class="name">${i.name}</div>
    </div>
  `).join('');
  grid.querySelectorAll('.inv-card').forEach(c => c.addEventListener('click', () => trySell(c.dataset.inv)));
}

function renderUpgrader() {
  const grid = document.getElementById('upgraderSelect');
  const btn = document.getElementById('doUpgradeBtn');
  const leftEmoji = document.getElementById('upgLeftEmoji');
  const leftName = document.getElementById('upgLeftName');
  const leftPrice = document.getElementById('upgLeftPrice');
  const rightEmoji = document.getElementById('upgRightEmoji');
  const rightName = document.getElementById('upgRightName');
  const rightPrice = document.getElementById('upgRightPrice');
  const leftCard = document.getElementById('upgLeftCard');
  const rightCard = document.getElementById('upgRightCard');
  const slider = document.getElementById('chanceSlider');
  const chanceText = document.getElementById('upgChanceText');
  const circleFill = document.getElementById('upgCircleFill');
  if (!grid) return;

  if (state.inventory.length === 0) { grid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:#666;">Нет персонажей</p>'; } 
  else {
    grid.innerHTML = state.inventory.map(i => {
      const price = i.sellPrice || 10;
      return `
      <div class="upg-inv-card rarity-${i.rarity} ${selectedUpgradeChar === i.invId ? 'selected' : ''}" data-invid="${i.invId}">
        <div class="upg-inv-emoji" style="border-radius:50%; overflow:hidden; width:35px; height:35px; flex-shrink:0;">
          <img src="${i.img || i.emoji}" style="width:100%; height:100%; object-fit:cover;">
        </div>
        <div class="upg-inv-info">
          <div class="upg-inv-name">${i.name}</div>
          <div class="upg-inv-price">💰 ${price.toLocaleString('ru-RU')}</div>
        </div>
      </div>`;
    }).join('');
    grid.querySelectorAll('.upg-inv-card').forEach(el => {
      el.addEventListener('click', () => { selectedUpgradeChar = parseInt(el.dataset.invid); selectedTarget = null; renderUpgrader(); });
    });
  }

  if (selectedUpgradeChar) {
    const item = state.inventory.find(i => i.invId === selectedUpgradeChar);
    if (item) {
      leftEmoji.innerHTML = `<img src="${item.img || item.emoji}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`;
      leftName.textContent = item.name;
      leftPrice.textContent = `💰 ${item.sellPrice.toLocaleString('ru-RU')}`;
      leftCard.classList.add('selected');
    }
  } else {
    leftEmoji.textContent = '❓'; leftName.textContent = 'Выберите'; leftPrice.textContent = ''; leftCard.classList.remove('selected');
  }

  if (selectedTarget) {
    rightEmoji.innerHTML = `<img src="${selectedTarget.img || selectedTarget.emoji}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`;
    rightName.textContent = selectedTarget.name;
    rightPrice.textContent = `💰 ${selectedTarget.price.toLocaleString('ru-RU')}`;
    rightCard.classList.add('selected');
  } else {
    rightEmoji.textContent = '❓'; rightName.textContent = 'Выберите цель'; rightPrice.textContent = ''; rightCard.classList.remove('selected');
  }

  if (selectedUpgradeChar && selectedTarget) {
    const item = state.inventory.find(i => i.invId === selectedUpgradeChar);
    let maxChance = Math.floor((item.sellPrice / selectedTarget.price) * 100);
    if (maxChance > 95) maxChance = 95; if (maxChance < 1) maxChance = 1;
    slider.max = maxChance; if (selectedChance > maxChance) selectedChance = maxChance; slider.value = selectedChance;
    chanceText.textContent = selectedChance + '%';
    const offset = 251.2 - (251.2 * selectedChance / 100); circleFill.style.strokeDashoffset = offset;
    if (selectedChance < 30) circleFill.style.stroke = '#ef4444'; else if (selectedChance < 60) circleFill.style.stroke = '#eab308'; else circleFill.style.stroke = '#22c55e';
    btn.disabled = false; btn.innerHTML = 'ПРОКАЧАТЬ';
  } else {
    slider.max = 95; btn.disabled = true; btn.innerHTML = 'ВЫБЕРИТЕ ЦЕЛЬ';
  }
}

window.openTargetSelect = function() {
  if (!selectedUpgradeChar) return toast('Сначала выберите персонажа!');
  const currentItem = state.inventory.find(i => i.invId === selectedUpgradeChar);
  if (!currentItem) return;
  const currentPrice = currentItem.sellPrice;
  const allCharacters = [
    { name: 'Илон Маск', img: 'musk.jpg', sellPrice: 20 },
    { name: 'Джефф Безос', img: 'bezos.jpg', sellPrice: 30 },
    { name: 'Билл Гейтс', img: 'gates.jpg', sellPrice: 45 },
    { name: 'Стив Джобс', img: 'jobs.jpg', sellPrice: 60 },
    { name: 'Лео ДиКаприо', img: 'dicaprio.jpg', sellPrice: 250 },
    { name: 'Майкл Джексон', img: 'jackson.jpg', sellPrice: 350 },
    { name: 'Дуэйн Скала', img: 'rock.jpg', sellPrice: 450 },
    { name: 'Мистер Бист', img: 'mrbeast.jpg', sellPrice: 600 },
    { name: 'Майкл Джордан', img: 'jordan.jpg', sellPrice: 3000 },
    { name: 'Лионель Месси', img: 'messi.jpg', sellPrice: 5500 },
    { name: 'Криштиану Роналду', img: 'ronaldo.jpg', sellPrice: 40000 },
    { name: 'Дональд Трамп', img: 'trump.jpg', sellPrice: 200000 }
  ];
  const availableTargets = allCharacters.filter(t => t.sellPrice > currentPrice);
  if (availableTargets.length === 0) return toast('Нет доступных целей');
  availableTargets.sort((a, b) => a.sellPrice - b.sellPrice);

  const modal = document.createElement('div');
  modal.className = 'modal active';
  modal.id = 'tempTargetSelect';
  let html = `<div class="target-select-modal">
    <h3 style="margin-bottom: 10px;">Выбери цель</h3>
    <p style="font-size: 12px; color: #aaa; margin-bottom: 15px;">Дороже ${currentPrice.toLocaleString('ru-RU')}:</p>
    <div class="target-grid">`;
  availableTargets.forEach(t => {
    html += `
      <div class="target-slot rarity-common" onclick="pickTarget('${t.name}', '${t.img}', ${t.sellPrice})">
        <div style="width:50px; height:50px; margin:0 auto; border-radius:50%; overflow:hidden; margin-bottom:5px; border: 2px solid #555;">
          <img src="${t.img}" style="width:100%; height:100%; object-fit:cover;">
        </div>
        <div style="font-size: 12px; color: #fff; margin-top: 5px;">${t.name}</div>
        <div style="font-size: 10px; color: #ffd700;">💰 ${t.sellPrice.toLocaleString('ru-RU')}</div>
      </div>`;
  });
  html += `</div><button onclick="document.getElementById('tempTargetSelect').remove()" style="margin-top: 20px; background: #333; border: none; padding: 10px 20px; color: #fff; border-radius: 10px; cursor: pointer;">Отмена</button></div>`;
  modal.innerHTML = html; document.body.appendChild(modal);
}

window.pickTarget = function(name, img, price) {
  selectedTarget = { name, img, price };
  document.getElementById('tempTargetSelect').remove();
  const item = state.inventory.find(i => i.invId === selectedUpgradeChar);
  if (item) {
    let maxChance = Math.floor((item.sellPrice / price) * 100);
    if (maxChance > 95) maxChance = 95; if (maxChance < 1) maxChance = 1;
    selectedChance = maxChance;
  }
  renderUpgrader();
}

function renderCollections() {
  const list = document.getElementById('collectionsList');
  if (!list) return;
  list.innerHTML = state.collections.map(c => `
    <div class="collection-row ${c.completed ? 'done' : ''}">
      <div>${c.emoji} ${c.name}</div>
      <div class="collection-bonus">${c.completed ? '✅ Собрано' : `💰 ${c.bonus.toLocaleString('ru-RU')}`}</div>
    </div>
  `).join('');
}

function renderProfile() {
  const el = document.getElementById('profileName');
  if (el) el.textContent = state.user.username || 'User';
  const rank = document.getElementById('myRank'); if (rank) rank.textContent = state.user.rank || '-';
  const ref = document.getElementById('refCount'); if (ref) ref.textContent = state.user.refCount;
  const streak = document.getElementById('dailyStreak'); if (streak) streak.textContent = state.user.dailyStreak;
  loadLeaderboard();
}

async function loadLeaderboard() {
  try {
    const data = await api('/api/leaderboard');
    const el = document.getElementById('leaderboard');
    if (!el) return;
    el.innerHTML = data.top.map((u, i) => `
      <div class="lb-row ${u.id === data.myId ? 'me' : ''}">
        <div class="lb-rank">#${i + 1}</div><div class="lb-name">${u.username || 'Аноним'}</div>
        <div class="lb-coins">💰 ${u.coins.toLocaleString('ru-RU')}</div>
      </div>
    `).join('');
  } catch (e) { console.error(e); }
}

const clickBtn = document.getElementById('clickBtn');
if (clickBtn) {
  clickBtn.addEventListener('click', () => {
    playSound('click');
    const gain = state.user.tapPower * state.user.multiplier;
    pendingTaps++; state.user.totalTaps++; state.user.coins += gain;
    document.getElementById('coins').textContent = Math.floor(state.user.coins).toLocaleString('ru-RU');
    document.getElementById('totalTaps').textContent = state.user.totalTaps;
    renderUpgrades(); renderCases();
  });
}

setInterval(async () => {
  if (pendingTaps === 0 || syncing) return;
  const count = pendingTaps; pendingTaps = 0; syncing = true;
  try {
    const res = await api('/api/tap', 'POST', { count });
    state.user.coins = res.coins; state.user.totalTaps = res.totalTaps;
    document.getElementById('coins').textContent = Math.floor(res.coins).toLocaleString('ru-RU');
  } catch (e) { pendingTaps += count; } finally { syncing = false; }
}, 1000);

async function openCase(caseId) {
  if (isOpeningCase) return; 
  const box = state.cases.find(c => c.id === caseId);
  if (!box || state.user.coins < box.price) return toast('Недостаточно монет!');
  playSound('buy'); isOpeningCase = true; 
  closeModals(); 
  const modal = document.getElementById('caseModal');
  const strip = document.getElementById('rouletteStrip');
  const card = document.getElementById('caseResultCard');
  const closeBtn = document.getElementById('closeModal');
  strip.style.transition = 'none'; strip.style.transform = 'translateX(0)';
  strip.innerHTML = '<div style="width:100%; text-align:center; color:#666; padding-top: 50px;">Загрузка...</div>'; 
  await new Promise(r => setTimeout(r, 50)); 
  modal.classList.add('active'); card.style.display = 'none'; closeBtn.style.display = 'none';

  try {
    const result = await api('/api/case/open', 'POST', { caseId });
    state.user.coins = result.coins;
    
    // ПУЛ КАРТИНОК ДЛЯ ЛЕНТЫ
    const emojiPools = {
      common: ['musk.jpg', 'bezos.jpg', 'gates.jpg', 'jobs.jpg'],
      rare: ['dicaprio.jpg', 'jackson.jpg', 'rock.jpg', 'mrbeast.jpg'],
      epic: ['jordan.jpg', 'messi.jpg'],
      legendary: ['ronaldo.jpg'],
      mythic: ['trump.jpg']
    };
    const raritiesList = ['common', 'common', 'common', 'rare', 'rare', 'epic', 'legendary', 'mythic'];
    
    let stripHtml = '';
    // 50 элементов ДО выигрыша
    for (let i = 0; i < 50; i++) {
      const rar = raritiesList[Math.floor(Math.random() * raritiesList.length)];
      const pool = emojiPools[rar];
      const imgSrc = pool[Math.floor(Math.random() * pool.length)];
      stripHtml += `<div class="roll-item rarity-${rar}" style="border-radius:50%; overflow:hidden;"><img src="${imgSrc}" style="width:100%; height:100%; object-fit:cover;"></div>`;
    }
    
    // Выигрыш
    stripHtml += `<div class="roll-item rarity-${result.rarity}" style="border-radius:50%; overflow:hidden;"><img src="${result.character.img}" style="width:100%; height:100%; object-fit:cover;"></div>`;
    
    // 20 элементов ПОСЛЕ выигрыша
    for (let i = 0; i < 20; i++) {
      const rar = raritiesList[Math.floor(Math.random() * raritiesList.length)];
      const pool = emojiPools[rar];
      const imgSrc = pool[Math.floor(Math.random() * pool.length)];
      stripHtml += `<div class="roll-item rarity-${rar}" style="border-radius:50%; overflow:hidden;"><img src="${imgSrc}" style="width:100%; height:100%; object-fit:cover;"></div>`;
    }
    
    strip.innerHTML = stripHtml;

    setTimeout(() => {
      const container = document.querySelector('.roulette-container');
      const containerWidth = container ? container.clientWidth : 300; 
      const itemWidth = 140; 
      const itemCenter = (50 * itemWidth) + (itemWidth / 2);
      const screenCenter = containerWidth / 2;
      const randomOffset = Math.floor(Math.random() * 40) - 20; 
      const targetPosition = -(itemCenter - screenCenter + randomOffset);
      playSound('spin');
      strip.style.transition = 'transform 5s cubic-bezier(0.15, 0.9, 0.25, 1)';
      strip.style.transform = `translateX(${targetPosition}px)`;

      setTimeout(() => {
        const colors = { common:'#888', rare:'#3b82f6', epic:'#a855f7', legendary:'#f59e0b', mythic:'#ef4444' };
        const names = { common:'Обычный', rare:'Редкий', epic:'Эпический', legendary:'Легендарный', mythic:'Мифический' };
        card.innerHTML = `
          <div style="width: 120px; height: 120px; margin: 0 auto; border-radius:50%; overflow:hidden; border: 4px solid ${colors[result.rarity]}; box-shadow: 0 0 30px ${colors[result.rarity]};">
            <img src="${result.character.img}" style="width:100%; height:100%; object-fit:cover;">
          </div>
          <div style="font-size: 24px; font-weight: bold; margin-top: 15px; color: #fff;">${result.character.name}</div>
          <div style="color:${colors[result.rarity]}; text-transform: uppercase; letter-spacing: 1px; margin-top: 5px; font-weight: bold;">${names[result.rarity]}</div>
        `;
        card.style.display = 'block'; closeBtn.style.display = 'inline-block';
        if (result.rarity === 'legendary' || result.rarity === 'mythic') playSound('win_legendary');
        else if (result.rarity === 'epic') playSound('win_rare');
        closeBtn.onclick = () => { closeModals(); loadMe(); };
        isOpeningCase = false; 
      }, 5100); 
    }, 50);
  } catch (e) { closeModals(); toast(e.data?.error || 'Ошибка сервера'); isOpeningCase = false; }
}

async function buyUpgrade(id) {
  const upg = state.upgrades.find(u => u.id === id);
  if (!upg) return;
  if (state.user.coins < upg.nextPrice) return toast('Недостаточно монет! Подожди 1 секунду.');
  try {
    playSound('buy');
    const res = await api('/api/upgrade/buy', 'POST', { upgradeId: id });
    state.user.coins = res.coins; toast(`✅ Куплено (Lv.${res.newLevel})`); await loadMe();
  } catch (e) { toast(e.data?.error || 'Ошибка покупки'); }
}

async function trySell(invId) {
  const item = state.inventory.find(i => i.invId == invId);
  if (!item) return;
  if (!confirm(`Продать "${item.name}" (${item.rarity})?`)) return;
  try {
    playSound('buy');
    const res = await api('/api/sell', 'POST', { invId });
    state.user.coins = res.coins; toast(`💰 +${res.sold}`); await loadMe();
  } catch (e) { toast(e.data?.error || 'Ошибка'); }
}

const dailyBtn = document.getElementById('dailyBtn');
if (dailyBtn) {
  dailyBtn.addEventListener('click', async () => {
    try {
      const res = await api('/api/daily', 'POST');
      state.user.coins = res.coins; toast(`🎁 Бонус: +${res.reward} (стрик ${res.streak})`); await loadMe();
    } catch (e) {
      if (e.data?.nextIn) toast(`⏳ Через ${Math.ceil(e.data.nextIn / 3600000)}ч`);
      else toast(e.data?.error || 'Ошибка');
    }
  });
}

const promoBtn = document.getElementById('promoBtn');
if (promoBtn) {
  promoBtn.addEventListener('click', async () => {
    const input = document.getElementById('promoInput');
    const code = input.value.trim(); if (!code) return;
    try {
      const res = await api('/api/promo', 'POST', { code });
      state.user.coins = res.balance; input.value = ''; toast(`✅ Промокод: +${res.coins}`); await loadMe();
    } catch (e) { toast(e.data?.error || 'Ошибка'); }
  });
}

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    const target = document.getElementById('tab-' + tab.dataset.tab);
    if (target) target.classList.add('active');
    if (tab.dataset.tab === 'profile') loadLeaderboard();
  });
});

const startUpgradeBtn = document.getElementById('doUpgradeBtn');
const slider = document.getElementById('chanceSlider');
const circleFill = document.getElementById('upgCircleFill');
const chanceText = document.getElementById('upgChanceText');
const arrow = document.getElementById('upgArrow');

if (slider) {
  slider.addEventListener('input', (e) => {
    selectedChance = parseInt(e.target.value);
    chanceText.textContent = selectedChance + '%';
    const offset = 251.2 - (251.2 * selectedChance / 100);
    circleFill.style.strokeDashoffset = offset;
    if (selectedChance < 30) circleFill.style.stroke = '#ef4444'; else if (selectedChance < 60) circleFill.style.stroke = '#eab308'; else circleFill.style.stroke = '#22c55e';
  });
}

if (startUpgradeBtn) {
  startUpgradeBtn.addEventListener('click', async () => {
    if (!selectedUpgradeChar || !selectedTarget) return;
    startUpgradeBtn.disabled = true; startUpgradeBtn.textContent = 'Крутим...'; playSound('spin');
    try {
      const res = await api('/api/upgrade-character', 'POST', { invId: selectedUpgradeChar, chance: selectedChance, targetName: selectedTarget.name });
      let targetDeg = 0;
      if (res.success) targetDeg = Math.random() * (selectedChance * 3.6);
      else { const minDeg = selectedChance * 3.6; targetDeg = minDeg + Math.random() * (360 - minDeg); }
      const totalDeg = 360 * 5 + targetDeg; 
      arrow.style.transition = 'transform 3s cubic-bezier(0.1, 0.8, 0.2, 1)';
      arrow.style.transform = `rotate(${totalDeg}deg)`;

      setTimeout(() => {
        closeModals(); 
        const modal = document.getElementById('caseModal');
        const content = modal.querySelector('.modal-content');
        content.innerHTML = `
          <h2 style="color: ${res.success ? '#22c55e' : '#ef4444'}; margin-bottom: 20px;">${res.success ? 'УСПЕХ!' : 'ПРОВАЛ'}</h2>
          ${res.success 
            ? `<div style="width: 120px; height: 120px; margin: 0 auto; border-radius:50%; overflow:hidden; border: 4px solid #22c55e; box-shadow: 0 0 30px #22c55e;"><img src="${res.character.img}" style="width:100%; height:100%; object-fit:cover;"></div><h3 style="margin-top:15px;">${res.character.name}</h3>`
            : `<div style="font-size: 80px; margin: 20px 0;">💀</div><p style="color: #ef4444; font-weight: bold;">Вы проиграли!</p>`}
          <button id="closeUpgModal" class="action-btn" style="margin-top: 20px;">Забрать</button>`;
        modal.classList.add('active');
        document.getElementById('closeUpgModal').onclick = () => {
          closeModals(); selectedUpgradeChar = null; selectedTarget = null;
          arrow.style.transition = 'none'; arrow.style.transform = 'rotate(0deg)';
          startUpgradeBtn.innerHTML = 'ПРОКАЧАТЬ'; loadMe(); 
        };
      }, 3100); 
    } catch (e) { toast(e.data?.error || 'Ошибка сервера'); startUpgradeBtn.disabled = false; startUpgradeBtn.textContent = 'ПРОКАЧАТЬ'; }
  });
}

setInterval(async () => {
  if (state.user.autoTap > 0 || state.inventory.length > 0) { try { await loadMe(); } catch {} }
}, 30000);

loadMe();