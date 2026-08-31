const { Queue } = require("bullmq");
const { redisConnection } = require("../config/redis");

// Main job queue — all job types go through here
const jobQueue = new Queue("taskforge-jobs", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000, // First retry after 2s, then 4s, then 8s
    },
    removeOnComplete: {
      age: 24 * 3600, // Keep completed jobs for 24 hours
      count: 1000,    // Keep last 1000 completed jobs
    },
    removeOnFail: false, // Never auto-remove failed jobs — we move them to DLQ
  },
});

// Dead Letter Queue — permanently failed jobs land here
const deadLetterQueue = new Queue("taskforge-dlq", {
  connection: redisConnection,
});

console.log("✅ BullMQ queues initialized");

module.exports = { jobQueue, deadLetterQueue };
