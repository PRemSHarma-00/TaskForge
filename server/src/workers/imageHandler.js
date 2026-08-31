const sharp = require("sharp");
const path = require("path");
const fs = require("fs/promises");

/**
 * Process an image resize job.
 * If a real image path is provided, uses sharp to resize it.
 * Otherwise, simulates the work.
 */
const processImageResize = async (job) => {
  const { imagePath, width, height, format } = job.data;
  const startTime = Date.now();

  console.log(`🖼️  [Image Worker] Processing job ${job.id} → ${width}x${height}`);

  // Simulate failure if requested
  if (job.data.simulateFailure) {
    throw new Error("ENOMEM: Insufficient memory to process image");
  }

  // If a real image path is provided, actually resize it
  if (imagePath) {
    const outputDir = path.join(__dirname, "../../processed");
    await fs.mkdir(outputDir, { recursive: true });

    const outputFilename = `${job.id}_${width}x${height}.${format || "webp"}`;
    const outputPath = path.join(outputDir, outputFilename);

    await sharp(imagePath)
      .resize(width || 300, height || 300, { fit: "cover" })
      .toFormat(format || "webp")
      .toFile(outputPath);

    console.log(`🖼️  [Image Worker] Resized → ${outputPath}`);
    return {
      outputPath,
      dimensions: `${width}x${height}`,
      format: format || "webp",
      processingTime: Date.now() - startTime,
    };
  }

  // Simulated — fake some CPU-heavy work
  const delay = 2000 + Math.random() * 3000; // 2-5 seconds (image processing is slow)
  await new Promise((resolve) => setTimeout(resolve, delay));

  console.log(`🖼️  [Image Worker] Simulated resize (${Math.round(delay)}ms)`);
  return {
    outputPath: `/processed/sim_${job.id}.webp`,
    dimensions: `${width || 300}x${height || 300}`,
    format: format || "webp",
    simulated: true,
    processingTime: Date.now() - startTime,
  };
};

module.exports = { processImageResize };
