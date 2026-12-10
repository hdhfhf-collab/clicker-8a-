// Rate limiting: не больше N тапов/сек
const TAP_LIMIT_PER_SEC = 15;
const MAX_TAPS_PER_REQUEST = 50;

const tapBuckets = new Map(); // userId -> { count, resetAt }

function canTap(userId, count) {
  if (count <= 0 || count > MAX_TAPS_PER_REQUEST) return false;

  const now = Date.now();
  let bucket = tapBuckets.get(userId);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + 1000 };
    tapBuckets.set(userId, bucket);
  }
  if (bucket.count + count > TAP_LIMIT_PER_SEC) return false;
  bucket.count += count;
  return true;
}

// Кулдаун на открытие кейсов (1 сек)
const caseBuckets = new Map();
function canOpenCase(userId) {
  const now = Date.now();
  const last = caseBuckets.get(userId) || 0;
  if (now - last < 1000) return false;
  caseBuckets.set(userId, now);
  return true;
}

// Очистка старых записей раз в 30 сек
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of tapBuckets) if (now > v.resetAt + 5000) tapBuckets.delete(k);
}, 30000);

module.exports = { canTap, canOpenCase };