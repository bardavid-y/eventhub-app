const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const app = require('./app');

// Load .env from project root or service directory without overriding existing container env vars
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const API_PORT = process.env.API_PORT;
const MONGO_URI = process.env.MONGO_URI;

if (!API_PORT) {
  console.error('Missing required environment variable: API_PORT');
  process.exit(1);
}

if (!MONGO_URI) {
  console.error('Missing required environment variable: MONGO_URI');
  process.exit(1);
}

let server;
let isShuttingDown = false;

async function start() {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');

    server = app.listen(Number(API_PORT), () => {
      console.log(`EventHub API listening on port ${API_PORT}`);
    });
  } catch (err) {
    console.error('Failed to start EventHub API:', err.message);
    process.exit(1);
  }
}

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      console.log('HTTP server closed');
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
      console.log('MongoDB connection closed');
    }

    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (err) {
    console.error('Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start();
