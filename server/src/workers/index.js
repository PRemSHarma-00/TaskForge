/**
 * Worker Process Entry Point
 *
 * This runs as a SEPARATE Node.js process from the API server.
 * Terminal 1: node server.js       ← API (receives jobs)
 * Terminal 2: node src/workers/index.js  ← Workers (processes jobs)
 *
 * They communicate through Redis. That's the decoupling.
 */

require("dotenv").config();
const { Worker } = require("bullmq");
const mongoose = require("mongoose");
const { redisConnection } = require("../config/redis");
const Job = require("../models/Job");
const { processEmail } = require("./emailHandler");
const { processWebhook } = require("./webhookHandler");
const { processImageResize } = require("./imageHandler");
const { deadLetterQueue } = require("../queues/jobQueue");

// Connect to MongoDB (workers need DB access to update job status)
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => console.log("✅ Worker connected to MongoDB"))
  .catch((err) => {
    console.error("❌ Worker MongoDB error:", err.message);
    process.exit(1);
  });

// Route jobs to the correct handler based on job name
const jobHandlers = {
  email: processEmail,
  webhook: processWebhook,
  "image-resize": processImageResize,
};

// Create the main worker
const worker = new Worker(
  "taskforge-jobs",
  async (job) => {
    const handler = jobHandlers[job.name];
    if (!handler) {
      throw new Error(`Unknown job type: ${job.name}`);
    }

    // Update MongoDB: job is now active
    await Job.findOneAndUpdate(
      { bullJobId: job.id },
      {
        status: "active",
        $push: {
          events: {
            type: "active",
            message: `Worker picked up job (attempt ${job.attemptsMade + 1}/${job.opts.attempts})`,
          },
        },
      }
    );

    // Run the actual job handler
    const result = await handler(job);

    return result;
  },
  {
    connection: redisConnection,
    concurrency: 5, // Process up to 5 jobs simultaneously
    limiter: {
      max: 10,       // Max 10 jobs
      duration: 1000, // per second (rate limiting)
    },
  }
);

// ============================================
// Event Listeners — This is where the magic is
// ============================================

// Job completed successfully
worker.on("completed", async (job, result) => {
  console.log(`✅ Job ${job.id} (${job.name}) completed`);

  await Job.findOneAndUpdate(
    { bullJobId: job.id },
    {
      status: "completed",
      result,
      attempts: job.attemptsMade + 1,
      completedAt: new Date(),
      processingTime: result?.processingTime,
      $push: {
        events: {
          type: "completed",
          message: `Job completed successfully after ${job.attemptsMade + 1} attempt(s)`,
        },
      },
    }
  );
});

// Job failed (but may still retry)
worker.on("failed", async (job, err) => {
  const willRetry = job.attemptsMade < job.opts.attempts;

  console.log(
    `❌ Job ${job.id} (${job.name}) failed: ${err.message}` +
      (willRetry ? ` → retrying (${job.attemptsMade}/${job.opts.attempts})` : " → moving to DLQ")
  );

  if (willRetry) {
    // Job will be retried by BullMQ automatically
    await Job.findOneAndUpdate(
      { bullJobId: job.id },
      {
        status: "failed",
        error: err.message,
        attempts: job.attemptsMade,
        $push: {
          events: {
            type: "retrying",
            message: `Attempt ${job.attemptsMade} failed: ${err.message}. Retrying with backoff...`,
          },
        },
      }
    );
  } else {
    // All retries exhausted → Dead Letter Queue
    await Job.findOneAndUpdate(
      { bullJobId: job.id },
      {
        status: "dead",
        error: err.message,
        attempts: job.attemptsMade,
        $push: {
          events: {
            type: "dead",
            message: `All ${job.opts.attempts} attempts exhausted. Moved to Dead Letter Queue.`,
          },
        },
      }
    );

    // Add to DLQ with original job data for manual inspection/retry
    await deadLetterQueue.add("dead-job", {
      originalJobId: job.id,
      name: job.name,
      payload: job.data,
      error: err.message,
      attempts: job.attemptsMade,
      failedAt: new Date().toISOString(),
    });

    console.log(`☠️  Job ${job.id} moved to Dead Letter Queue`);
  }
});

// Worker error (not a job failure — the worker itself errored)
worker.on("error", (err) => {
  console.error("⚠️  Worker error:", err.message);
});

console.log("🏭 TaskForge worker started — listening for jobs...");
console.log(`   Concurrency: 5 | Rate limit: 10 jobs/sec`);
console.log(`   Job types: ${Object.keys(jobHandlers).join(", ")}`);

// Graceful shutdown
const shutdown = async () => {
  console.log("\n🛑 Shutting down worker...");
  await worker.close();
  await mongoose.connection.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
