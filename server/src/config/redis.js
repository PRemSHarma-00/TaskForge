const Redis = require("ioredis");

const redisConnection = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: parseInt(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  username: process.env.REDIS_USERNAME || undefined,
  maxRetriesPerRequest: null, // Required by BullMQ
};

// Standalone Redis client for idempotency keys, caching, etc.
const redisClient = new Redis({
  ...redisConnection,
  maxRetriesPerRequest: 3,
});

redisClient.on("connect", () => console.log("✅ Redis connected"));
redisClient.on("error", (err) => console.error("❌ Redis error:", err.message));

module.exports = { redisConnection, redisClient };
