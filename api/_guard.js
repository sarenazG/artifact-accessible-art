
const rateBuckets = new Map();
const responseCache = new Map();
const MAX_CACHE = 80;

export function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(req, namespace, maxPerWindow, windowMs = 60 * 60 * 1000) {
  const key = `${namespace}:${getClientIp(req)}`;
  const now = Date.now();
  const list = (rateBuckets.get(key) || []).filter(ts => now - ts < windowMs);
  if (list.length >= maxPerWindow) {
    rateBuckets.set(key, list);
    return { allowed: false, remaining: 0 };
  }
  list.push(now);
  rateBuckets.set(key, list);
  return { allowed: true, remaining: maxPerWindow - list.length };
}

export function getCached(key) {
  if (!responseCache.has(key)) return null;
  const val = responseCache.get(key);
  responseCache.delete(key);
  responseCache.set(key, val);
  return val;
}

export function setCached(key, val) {
  if (responseCache.size >= MAX_CACHE) {
    const oldest = responseCache.keys().next().value;
    responseCache.delete(oldest);
  }
  responseCache.set(key, val);
}
