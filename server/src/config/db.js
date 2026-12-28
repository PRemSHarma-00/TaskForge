const mongoose = require("mongoose");

let connectPromise = null;

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!connectPromise) {
    connectPromise = mongoose
      .connect(process.env.MONGODB_URI)
      .then((conn) => {
        console.log(`✅ MongoDB connected: ${conn.connection.host}`);
        return conn;
      })
      .catch((error) => {
        connectPromise = null;
        console.error(`❌ MongoDB connection error: ${error.message}`);
        process.exit(1);
      });
  }

  return connectPromise;
};

module.exports = connectDB;
