import dotenv from 'dotenv';
dotenv.config();

// Before anything else is loaded, so that Sentry sees every failure.
import { initSentry } from './lib/sentry';
initSentry();

import http from 'http';
import app from './app';
import { socketService } from './services/socket.service';
import { syncKiddooLibrary } from './modules/programs/programs.library';

const PORT = process.env.PORT || 3000;

// Create HTTP server from Express app
const server = http.createServer(app);

// Initialize Socket.io on the HTTP server
socketService.initialize(server);

server.listen(PORT, () => {
  console.log(`[Kiddoo] Server running at http://localhost:${PORT}`);
  console.log(`[Kiddoo] Health check: http://localhost:${PORT}/health`);
  console.log(`[Kiddoo] Socket.io ready for connections`);
  // Kiddoo's activity library, as written in the code (new and changed activities).
  syncKiddooLibrary()
    .then(({ created, updated }) => (created || updated) && console.log(`[Kiddoo] Activity library: ${created} added, ${updated} updated`))
    .catch((error) => console.error('[Kiddoo] Activity library sync failed', error));
});
