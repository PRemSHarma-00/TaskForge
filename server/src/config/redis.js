const Redis = require("ioredis");

const buildRedisConnection = (env = process.env) => {
  if (env.REDIS_URL) {
    const parsed = new URL(env.REDIS_URL);
    const connection = {
      host: parsed.hostname,
      port: parsed.port ? parseInt(parsed.port, 10) : 6379,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      maxRetriesPerRequest: null, // Required by BullMQ
    };

    if (parsed.pathname && parsed.pathname.length > 1) {
      const db = parseInt(parsed.pathname.slice(1), 10);
      if (!Number.isNaN(db)) {
        connection.db = db;
      }
    }

    if (parsed.protocol === "rediss:" || env.REDIS_TLS === "true") {
      connection.tls = {};
    }

    return connection;
  }

  const connection = {
    host: env.REDIS_HOST || "127.0.0.1",
    port: parseInt(env.REDIS_PORT, 10) || 6379,
    password: env.REDIS_PASSWORD || undefined,
    username: env.REDIS_USERNAME || undefined,
    maxRetriesPerRequest: null, // Required by BullMQ
  };

  if (env.REDIS_TLS === "true") {
    connection.tls = {};
  }

  return connection;
};

const redisConnection = buildRedisConnection();

// Standalone Redis client for idempotency keys, caching, etc.
const redisClient = new Redis({
  ...redisConnection,
  maxRetriesPerRequest: 3,
});

redisClient.on("connect", () => console.log("✅ Redis connected"));
redisClient.on("error", (err) => console.error("❌ Redis error:", err.message));

module.exports = { redisConnection, redisClient, buildRedisConnection };
