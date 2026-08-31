const { redisClient } = require("../config/redis");

/**
 * Idempotency Middleware
 *
 * If a client sends the same request twice (network glitch, double-click, etc.),
 * this ensures the job is only created once.
 *
 * How it works:
 * 1. Client sends header: Idempotency-Key: "abc123"
 * 2. We check Redis: does "idempotency:abc123" exist?
 *    - YES → return the cached response (job already created)
 *    - NO  → continue, and after job is created, cache the response for 24h
 */
const idempotency = async (req, res, next) => {
  const key = req.headers["idempotency-key"];

  // No key provided → skip idempotency check
  if (!key) return next();

  const redisKey = `idempotency:${key}`;

  try {
    const cached = await redisClient.get(redisKey);

    if (cached) {
      // Duplicate request — return the original response
      console.log(`🔁 Idempotent hit: ${key} (returning cached response)`);
      const parsed = JSON.parse(cached);
      return res.status(parsed.status).json(parsed.body);
    }

    // Store the key reference on the request so the route handler can cache the response
    req.idempotencyKey = key;
    req.cacheIdempotentResponse = async (status, body) => {
      await redisClient.setex(
        redisKey,
        24 * 60 * 60, // 24 hours TTL
        JSON.stringify({ status, body })
      );
    };

    next();
  } catch (err) {
    // If Redis is down, don't block the request — just skip idempotency
    console.error("⚠️  Idempotency check failed:", err.message);
    next();
  }
};

module.exports = idempotency;
