# TaskForge

Async job processing platform built with Node.js, Redis, and MongoDB. Queues background tasks, processes them in separate worker processes, and handles failures with exponential backoff and dead-letter queues.

```
User Request → API Server → Redis Queue → Worker Process → Result
                                ↓ (on failure)
                         Retry with backoff
                                ↓ (exhausted)
                        Dead Letter Queue
```

## Why This Exists

In production backends, work like sending emails, calling webhooks, or processing images shouldn't block the user's request. If it fails, it shouldn't be silently lost. TaskForge decouples this work from the request cycle — the API responds instantly, and workers handle the rest with built-in retry logic and failure tracking.

## Architecture

```
┌──────────────────┐         ┌──────────────────┐
│   Express API    │         │  React Dashboard │
│   (server.js)    │         │  (client/)       │
└────────┬─────────┘         └────────┬─────────┘
         │ POST /api/jobs             │ GET /api/jobs
         ▼                            ▼
┌──────────────────┐         ┌──────────────────┐
│    MongoDB       │◄────────│   REST API       │
│  (job records,   │         │  (CRUD + stats)  │
│   event timeline)│         └──────────────────┘
└──────────────────┘
         ▲
         │ status updates
┌────────┴─────────┐         ┌──────────────────┐
│  Worker Process  │◄────────│     Redis        │
│  (workers/       │  BullMQ │  (job queue)     │
│   index.js)      │         │                  │
└──────────────────┘         └──────────────────┘
```

**Two separate processes** communicate through Redis:
- **API Server** — accepts requests, validates, queues jobs, returns immediately
- **Worker** — listens to queue, processes jobs, retries on failure, updates MongoDB

## Features

- **Job Queue** — BullMQ-powered queue with Redis transport
- **3 Job Types** — Email, Webhook (real HTTP calls with HMAC signatures), Image Resize
- **Exponential Backoff** — Retry delays: 2s → 4s → 8s (configurable)
- **Dead Letter Queue** — Permanently failed jobs are preserved for inspection and manual retry
- **Idempotency** — Redis-backed middleware prevents duplicate job creation
- **Priority Queues** — High-priority jobs are processed before low-priority ones
- **Rate Limiting** — Workers throttled to prevent overwhelming downstream services
- **Event Timeline** — Full lifecycle tracking: created → queued → active → retrying → completed/dead
- **Bull Board** — Built-in visual queue monitor at `/admin/queues`
- **Dashboard** — Minimalist React UI for job management and monitoring

## Tech Stack

| Component | Technology |
|-----------|-----------|
| API | Express.js |
| Queue | BullMQ + Redis (ioredis) |
| Database | MongoDB (Mongoose) |
| Workers | Separate Node.js processes |
| Monitoring | Bull Board |
| Frontend | React (Vite) |

## Getting Started

### Prerequisites

- Node.js 18+
- MongoDB (local or [Atlas free tier](https://www.mongodb.com/cloud/atlas))
- Redis (local or [Redis Cloud free tier](https://redis.io/try-free/))

### Setup

```bash
# Clone
git clone https://github.com/YOUR_USERNAME/taskforge.git
cd taskforge

# Backend
cd server
npm install
cp .env.example .env   # Add your MongoDB URI and Redis credentials
npm run dev             # Terminal 1 — API server on :5000

# Worker (separate terminal)
npm run worker:dev      # Terminal 2 — Worker process

# Frontend (separate terminal)
cd ../client
npm install
npm run dev             # Terminal 3 — Dashboard on :3000
```

### Environment Variables

```env
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/taskforge
REDIS_HOST=your-redis-host
REDIS_PORT=6379
REDIS_PASSWORD=your-redis-password
REDIS_USERNAME=default
PORT=5000
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/jobs` | Create a new job |
| GET | `/api/jobs` | List jobs (supports `?status=`, `?name=`, `?page=`, `?limit=`) |
| GET | `/api/jobs/stats` | Dashboard statistics |
| GET | `/api/jobs/:id` | Get job with full event timeline |
| POST | `/api/jobs/:id/retry` | Retry a failed/dead job |
| DELETE | `/api/jobs/:id` | Cancel a waiting job |
| GET | `/api/jobs/dlq/list` | List dead letter queue |

### Create a Job

```bash
curl -X POST http://localhost:5000/api/jobs \
  -H "Content-Type: application/json" \
  -d '{
    "name": "email",
    "payload": { "to": "user@example.com", "subject": "Hello!" },
    "priority": 1
  }'
```

### Simulate a Failure (triggers retry + DLQ)

```bash
curl -X POST http://localhost:5000/api/jobs \
  -H "Content-Type: application/json" \
  -d '{
    "name": "webhook",
    "payload": { "url": "https://httpstat.us/500" },
    "simulateFailure": true
  }'
```

## Job Lifecycle

```
Created → Queued → Active → Completed ✅
                     ↓
                  Failed → Retry (backoff: 2s) → Active → Failed → Retry (4s) → Active → Failed
                                                                                            ↓
                                                                               Dead Letter Queue ☠️
                                                                                            ↓
                                                                                    Manual Retry ↻
```

## Project Structure

```
taskforge/
├── server/
│   ├── server.js                    # Express API + Bull Board
│   ├── src/
│   │   ├── config/
│   │   │   ├── db.js                # MongoDB connection
│   │   │   └── redis.js             # Redis connection (ioredis)
│   │   ├── middleware/
│   │   │   └── idempotency.js       # Duplicate prevention via Redis
│   │   ├── models/
│   │   │   └── Job.js               # Mongoose schema with event timeline
│   │   ├── queues/
│   │   │   └── jobQueue.js          # BullMQ queue + DLQ setup
│   │   ├── routes/
│   │   │   └── jobRoutes.js         # REST API endpoints
│   │   └── workers/
│   │       ├── index.js             # Worker entry point (separate process)
│   │       ├── emailHandler.js      # Email job processor
│   │       ├── webhookHandler.js    # Webhook with HMAC signatures
│   │       └── imageHandler.js      # Image resize (sharp)
│   ├── package.json
│   └── .env.example
├── client/
│   ├── src/
│   │   ├── App.jsx                  # Dashboard, job list, detail modal
│   │   ├── index.css                # Minimalist black/grey/white theme
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
└── .gitignore
```

## License

MIT
