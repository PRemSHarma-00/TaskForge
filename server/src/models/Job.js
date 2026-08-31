const mongoose = require("mongoose");

const eventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["created", "queued", "active", "attempt", "completed", "failed", "retrying", "dead"],
      required: true,
    },
    message: { type: String },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const jobSchema = new mongoose.Schema(
  {
    // BullMQ job ID — links this Mongo doc to the queue job
    bullJobId: { type: String, index: true },

    // Job definition
    name: {
      type: String,
      enum: ["email", "webhook", "image-resize"],
      required: true,
    },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    priority: {
      type: Number,
      default: 3, // 1 = highest, 5 = lowest
      min: 1,
      max: 5,
    },

    // Status tracking
    status: {
      type: String,
      enum: ["waiting", "active", "completed", "failed", "dead"],
      default: "waiting",
    },

    // Results
    result: { type: mongoose.Schema.Types.Mixed },
    error: { type: String },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },

    // Timeline — the interview goldmine
    events: [eventSchema],

    // Idempotency
    idempotencyKey: { type: String, unique: true, sparse: true },

    // Timing
    completedAt: { type: Date },
    processingTime: { type: Number }, // ms
  },
  {
    timestamps: true, // adds createdAt, updatedAt
  }
);

// Index for dashboard queries — filter by status, sort by newest
jobSchema.index({ status: 1, createdAt: -1 });
jobSchema.index({ name: 1, status: 1 });

module.exports = mongoose.model("Job", jobSchema);
