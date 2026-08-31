/**
 * Combined entry point for deployment.
 * Starts both the API server and the worker in one process.
 *
 * In development, you run them separately:
 *   Terminal 1: npm run dev        (API only)
 *   Terminal 2: npm run worker:dev (Worker only)
 *
 * In production (single free-tier instance):
 *   npm start → runs this file → starts both
 *
 * The code is still architecturally decoupled — the worker
 * logic lives in its own files. Scaling up just means
 * separating them into two services again.
 */

// Start the API server (this also sets up Express, MongoDB, Bull Board)
require("./server");

// Start the worker in the same process
require("./src/workers/index");

console.log("🔥 Running in combined mode (API + Worker)");
