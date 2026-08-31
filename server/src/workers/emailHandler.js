const nodemailer = require("nodemailer");

// If SMTP credentials are configured, use real email
// Otherwise, use a simulated sender (logs to console)
const createTransporter = () => {
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: parseInt(process.env.SMTP_PORT) || 587,
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return null; // No transporter = simulate mode
};

/**
 * Process an email job.
 * If SMTP is configured, sends a real email via Nodemailer.
 * Otherwise, simulates with a delay (for demo/development).
 */
const processEmail = async (job) => {
  const { to, subject, body } = job.data;
  const startTime = Date.now();

  console.log(`📧 [Email Worker] Processing job ${job.id} → ${to}`);

  // Simulate occasional failures for demo purposes
  // In production, failures happen naturally (SMTP down, invalid address, etc.)
  if (job.data.simulateFailure) {
    throw new Error("SMTP_TIMEOUT: Connection to mail server timed out");
  }

  const transporter = createTransporter();

  if (transporter) {
    // Real email sending
    const info = await transporter.sendMail({
      from: process.env.SMTP_USER,
      to,
      subject: subject || "TaskForge Notification",
      html: body || "<p>Hello from TaskForge!</p>",
    });
    console.log(`📧 [Email Worker] Sent real email: ${info.messageId}`);
    return {
      messageId: info.messageId,
      to,
      processingTime: Date.now() - startTime,
    };
  } else {
    // Simulated — fake some processing time
    const delay = 1000 + Math.random() * 2000; // 1-3 seconds
    await new Promise((resolve) => setTimeout(resolve, delay));
    console.log(`📧 [Email Worker] Simulated email to ${to} (${Math.round(delay)}ms)`);
    return {
      messageId: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      to,
      simulated: true,
      processingTime: Date.now() - startTime,
    };
  }
};

module.exports = { processEmail };
