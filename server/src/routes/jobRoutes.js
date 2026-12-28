const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Job = require("../models/Job");
const { jobQueue, deadLetterQueue } = require("../queues/jobQueue");
const idempotency = require("../middleware/idempotency");

// ============================================
// POST /api/jobs — Create a new job
// ============================================
router.post("/", idempotency, async (req, res) => {
  try {
    const { name, payload, priority, simulateFailure } = req.body;

    // Validate job type
    const validTypes = ["email", "webhook", "image-resize"];
    if (!name || !validTypes.includes(name)) {
      return res.status(400).json({
        error: `Invalid job type. Must be one of: ${validTypes.join(", ")}`,
      });
    }

    if (!payload || typeof payload !== "object") {
      return res.status(400).json({ error: "Payload must be a non-empty object" });
    }

    // Validate payload based on job type
    if (name === "email" && !payload.to) {
      return res.status(400).json({ error: "Email jobs require payload.to" });
    }
    if (name === "webhook" && !payload.url) {
      return res.status(400).json({ error: "Webhook jobs require payload.url" });
    }

    // Pre-allocate IDs so bullJobId exists in MongoDB before the worker can pick up the job
    const jobId = new mongoose.Types.ObjectId();
    const bullJobId = jobId.toString();

    // Create MongoDB record first
    const jobDoc = await Job.create({
      _id: jobId,
      bullJobId,
      name,
      payload: { ...payload, simulateFailure: simulateFailure || false },
      priority: priority || 3,
      status: "waiting",
      idempotencyKey: req.idempotencyKey || undefined,
      events: [{ type: "created", message: `Job created with priority ${priority || 3}` }],
    });

    // Add to BullMQ queue (clean up MongoDB record if enqueue fails)
    let bullJob;
    try {
      bullJob = await jobQueue.add(name, {
        ...payload,
        simulateFailure: simulateFailure || false,
      }, {
        priority: priority || 3,
        jobId: bullJobId, // Link BullMQ job to MongoDB doc
      });
    } catch (queueErr) {
      await Job.findByIdAndDelete(jobDoc._id).catch(() => {});
      throw queueErr;
    }

    // Append queued event atomically so we don't overwrite concurrent worker status updates
    await Job.updateOne(
      { _id: jobDoc._id },
      { $push: { events: { type: "queued", message: "Added to processing queue" } } }
    );

    const response = {
      success: true,
      job: {
        id: jobDoc._id,
        bullJobId: bullJob.id,
        name: jobDoc.name,
        status: jobDoc.status,
        priority: jobDoc.priority,
        createdAt: jobDoc.createdAt,
      },
    };

    // Cache response for idempotency
    if (req.cacheIdempotentResponse) {
      await req.cacheIdempotentResponse(201, response);
    }

    res.status(201).json(response);
  } catch (err) {
    // Handle duplicate idempotency key
    if (err.code === 11000 && err.keyPattern?.idempotencyKey) {
      const existing = await Job.findOne({ idempotencyKey: req.idempotencyKey });
      return res.status(200).json({
        success: true,
        message: "Job already exists (idempotent)",
        job: existing,
      });
    }
    console.error("Create job error:", err);
    res.status(500).json({ error: "Failed to create job" });
  }
});

// ============================================
// GET /api/jobs — List all jobs with filters
// ============================================
router.get("/", async (req, res) => {
  try {
    const { status, name, page = 1, limit = 20, sort = "-createdAt" } = req.query;

    const filter = {};
    if (status) filter.status = status;
    if (name) filter.name = name;

    const jobs = await Job.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .select("-events"); // Exclude events for list view (fetch per-job)

    const total = await Job.countDocuments(filter);

    res.json({
      jobs,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error("List jobs error:", err);
    res.status(500).json({ error: "Failed to fetch jobs" });
  }
});

// ============================================
// GET /api/jobs/stats — Dashboard statistics
// ============================================
router.get("/stats", async (req, res) => {
  try {
    const stats = await Job.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
    ]);

    const byType = await Job.aggregate([
      {
        $group: {
          _id: "$name",
          count: { $sum: 1 },
          completed: {
            $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
          },
          failed: {
            $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
          },
        },
      },
    ]);

    // Convert aggregation to a clean object
    const statusCounts = {
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      dead: 0,
    };
    stats.forEach((s) => (statusCounts[s._id] = s.count));

    const totalJobs = Object.values(statusCounts).reduce((a, b) => a + b, 0);

    res.json({
      total: totalJobs,
      byStatus: statusCounts,
      byType,
    });
  } catch (err) {
    console.error("Stats error:", err);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

// ============================================
// GET /api/jobs/:id — Get single job with full timeline
// ============================================
router.get("/:id", async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ error: "Job not found" });
    res.json(job);
  } catch (err) {
    console.error("Get job error:", err);
    res.status(500).json({ error: "Failed to fetch job" });
  }
});

// ============================================
// POST /api/jobs/:id/retry — Manually retry a failed/dead job
// ============================================
router.post("/:id/retry", async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ error: "Job not found" });

    if (!["failed", "dead"].includes(job.status)) {
      return res.status(400).json({
        error: `Cannot retry a job with status: ${job.status}. Only failed/dead jobs can be retried.`,
      });
    }

    const prevStatus = job.status;
    const prevBullJobId = job.bullJobId;
    const prevError = job.error;
    const retryBullJobId = `${job._id.toString()}-retry-${Date.now()}`;

    // Persist new bullJobId and waiting status BEFORE enqueueing so worker updates match
    job.status = "waiting";
    job.bullJobId = retryBullJobId;
    job.error = undefined;
    job.events.push({
      type: "queued",
      message: "Manually retried — re-added to queue",
    });
    await job.save();

    let bullJob;
    try {
      bullJob = await jobQueue.add(job.name, job.payload, {
        priority: job.priority,
        jobId: retryBullJobId,
      });
    } catch (queueErr) {
      job.status = prevStatus;
      job.bullJobId = prevBullJobId;
      job.error = prevError;
      job.events.pop();
      await job.save().catch(() => {});
      throw queueErr;
    }

    res.json({
      success: true,
      message: "Job re-queued for processing",
      job: {
        id: job._id,
        bullJobId: bullJob.id,
        status: job.status,
      },
    });
  } catch (err) {
    console.error("Retry job error:", err);
    res.status(500).json({ error: "Failed to retry job" });
  }
});

// ============================================
// DELETE /api/jobs/:id — Cancel a waiting job
// ============================================
router.delete("/:id", async (req, res) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ error: "Job not found" });

    if (job.status !== "waiting") {
      return res.status(400).json({
        error: `Cannot cancel a job with status: ${job.status}. Only waiting jobs can be cancelled.`,
      });
    }

    // Remove from BullMQ queue
    const bullJob = await jobQueue.getJob(job.bullJobId);
    if (bullJob) await bullJob.remove();

    // Remove from MongoDB
    await Job.findByIdAndDelete(req.params.id);

    res.json({ success: true, message: "Job cancelled and removed" });
  } catch (err) {
    console.error("Delete job error:", err);
    res.status(500).json({ error: "Failed to cancel job" });
  }
});

// ============================================
// GET /api/jobs/dlq/list — List dead letter queue
// ============================================
router.get("/dlq/list", async (req, res) => {
  try {
    const deadJobs = await Job.find({ status: "dead" })
      .sort("-updatedAt")
      .limit(50);
    res.json({ deadJobs, count: deadJobs.length });
  } catch (err) {
    console.error("DLQ list error:", err);
    res.status(500).json({ error: "Failed to fetch DLQ" });
  }
});

module.exports = router;
