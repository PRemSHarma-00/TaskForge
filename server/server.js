require("dotenv").config();
const express = require("express");
const cors = require("cors");
const connectDB = require("./src/config/db");
const jobRoutes = require("./src/routes/jobRoutes");

// Bull Board — visual queue monitoring dashboard
const { createBullBoard } = require("@bull-board/api");
const { BullMQAdapter } = require("@bull-board/api/bullMQAdapter");
const { ExpressAdapter } = require("@bull-board/express");
const { jobQueue, deadLetterQueue } = require("./src/queues/jobQueue");

const app = express();

// ── Middleware ──────────────────────────────
const normalizeOrigin = (url) => url.trim().replace(/\/+$/, "");

const envOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map(normalizeOrigin)
  .filter(Boolean);

const allowedOrigins = [
  "http://localhost:3000",
  "http://localhost:5173",
  ...envOrigins,
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
      return callback(null, true);
    }
    callback(new Error(`CORS: ${origin} not allowed`));
  },
  credentials: true,
}));
app.use(express.json());

// ── Connect MongoDB ────────────────────────
connectDB();

// ── Bull Board Setup ───────────────────────
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath("/admin/queues");

createBullBoard({
  queues: [
    new BullMQAdapter(jobQueue),
    new BullMQAdapter(deadLetterQueue),
  ],
  serverAdapter,
});

app.use("/admin/queues", serverAdapter.getRouter());

// ── Routes ─────────────────────────────────
app.use("/api/jobs", jobRoutes);

// Health check
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "TaskForge API",
    endpoints: {
      jobs: "/api/jobs",
      stats: "/api/jobs/stats",
      queueDashboard: "/admin/queues",
    },
  });
});

// ── Start Server ───────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`\n🚀 TaskForge API running on http://localhost:${PORT}`);
  console.log(`📊 Queue Dashboard: http://localhost:${PORT}/admin/queues`);
  console.log(`📋 API: http://localhost:${PORT}/api/jobs\n`);
});
