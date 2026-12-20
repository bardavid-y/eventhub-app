const path = require('path');
const dotenv = require('dotenv');
const createApp = require('./app');

// Load .env from project root or service directory without overriding existing container env vars
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const WEB_PORT = process.env.WEB_PORT;
const API_URL = process.env.API_URL;

if (!WEB_PORT) {
  console.error('Missing required environment variable: WEB_PORT');
  process.exit(1);
}

if (!API_URL) {
  console.error('Missing required environment variable: API_URL');
  process.exit(1);
}

const app = createApp(API_URL);

const server = app.listen(Number(WEB_PORT), () => {
  console.log(`EventHub Web listening on port ${WEB_PORT}`);
});

let isShuttingDown = false;

function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`Received ${signal}. Shutting down Web service...`);

  const forceExitTimer = setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  server.close((err) => {
    clearTimeout(forceExitTimer);
    if (err) {
      console.error('Error closing HTTP server:', err);
      process.exit(1);
    }
    console.log('Web HTTP server closed');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
