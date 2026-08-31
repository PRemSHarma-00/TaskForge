const crypto = require("crypto");

/**
 * Process a webhook job.
 * Makes a real HTTP POST to the target URL with HMAC signature.
 * This is always "real" — it actually hits the URL.
 */
const processWebhook = async (job) => {
  const { url, payload, secret } = job.data;
  const startTime = Date.now();

  console.log(`🔗 [Webhook Worker] Processing job ${job.id} → ${url}`);

  // Simulate failure if requested
  if (job.data.simulateFailure) {
    throw new Error("ECONNREFUSED: Connection refused by target server");
  }

  const bodyString = JSON.stringify(payload || {});

  // Generate HMAC signature so the receiver can verify authenticity
  const signature = crypto
    .createHmac("sha256", secret || "taskforge-default-secret")
    .update(bodyString)
    .digest("hex");

  // Make the actual HTTP request
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000); // 10s timeout

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TaskForge-Signature": `sha256=${signature}`,
        "X-TaskForge-Delivery": job.id,
      },
      body: bodyString,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`Webhook returned HTTP ${response.status}: ${response.statusText}`);
    }

    console.log(`🔗 [Webhook Worker] Delivered to ${url} → ${response.status}`);
    return {
      statusCode: response.status,
      url,
      processingTime: Date.now() - startTime,
    };
  } catch (error) {
    clearTimeout(timeout);
    if (error.name === "AbortError") {
      throw new Error(`TIMEOUT: Webhook to ${url} timed out after 10s`);
    }
    throw error;
  }
};

module.exports = { processWebhook };
