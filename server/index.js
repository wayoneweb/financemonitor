const express = require('express');
const path = require('path');
const fs = require('fs');
const { init, getSetting, DB_FILE } = require('./db');
const { setSecret } = require('./auth');
const { router, publicRouter, staffRouter, HttpError } = require('./routes');

const PORT = process.env.PORT || 4000;

async function main() {
  await init();
  setSecret(process.env.JWT_SECRET || (await getSetting('jwt_secret')));

  const app = express();
  app.disable('x-powered-by');
  // 20 MB covers a 10 MB attachment after base64 encoding (~1.37x); the per-file limit is enforced in attachments.js
  app.use(express.json({ limit: '20mb' }));
  // public, read-only client view of a consultation timer (no login)
  app.use('/api/public', publicRouter, (err, req, res, next) =>
    res.status(err instanceof HttpError ? err.status : 500).json({ error: err instanceof HttpError ? err.message : 'Server error' })
  );
  // staff app API (phone + PIN; not behind the admin auth)
  app.use('/api/app', staffRouter, (err, req, res, next) =>
    res.status(err instanceof HttpError ? err.status : 500).json({ error: err instanceof HttpError ? err.message : 'Server error' })
  );
  app.use('/api', router);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve the built React app (client/dist) in production
  const dist = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false }));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`WayOne Finance server running on http://localhost:${PORT}`);
    console.log(`Database: ${DB_FILE}`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `\n*** Port ${PORT} is already in use. ***\n` +
          `An older copy of the server is probably still running with out-of-date code.\n` +
          `Stop it first (close its terminal / press Ctrl+C there, or end the "node" task),\n` +
          `then run the server again. On Windows you can free the port with:\n` +
          `    npx kill-port ${PORT}\n`
      );
    } else {
      console.error('Server error:', err);
    }
    process.exit(1);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
