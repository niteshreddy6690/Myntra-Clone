// Fixed-window limiter kept in process memory. Each server instance counts separately,
// so use a shared store (for example Redis) before running multiple instances.
const createRateLimiter = ({ windowMs, max }) => {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
      if (hits.size > 10000) {
        for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
      }
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  };
};

module.exports = { createRateLimiter };
