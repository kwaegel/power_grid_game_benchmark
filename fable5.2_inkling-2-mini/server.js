#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.map': 'application/json' };

// --- port selection ---------------------------------------------------
// Priority: --port flag > PORT env var > default 8080.
// If the port was defaulted (not explicitly requested) and is taken, we try
// the next port and keep going (up to MAX_ATTEMPTS) so `npm start` never dies
// with an unhandled EADDRINUSE. If the port was explicitly requested and is
// taken, we exit with a clear message instead of silently moving ports.
const MAX_ATTEMPTS = 20;
const DEFAULT_PORT = 8080;

function fail(msg) {
  console.error(`server: ${msg}`);
  process.exit(1);
}

function parsePortValue(raw, source) {
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail(`invalid port "${raw}" from ${source} (expected 1-65535).`);
  }
  return port;
}

function parseArgs(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      console.log('Usage: node server.js [--port <n>]\n\n' +
        'Serves Lumen Valley at http://127.0.0.1:<port>/.\n' +
        'Port priority: --port flag > PORT env var > 8080.\n' +
        'If the default port is busy, the next free port is used (up to 20 attempts).\n' +
        'If you pass --port or set PORT and it is busy, the server exits with an error.');
      process.exit(0);
    }
    if (a.startsWith('--port=')) {
      return { port: parsePortValue(a.slice('--port='.length), '--port'), explicit: true };
    }
    if (a === '--port') {
      if (i + 1 >= argv.length) fail('--port requires a value (1-65535).');
      return { port: parsePortValue(argv[++i], '--port'), explicit: true };
    }
  }
  const envPort = process.env.PORT;
  if (envPort != null && envPort !== '') {
    return { port: parsePortValue(envPort, 'PORT'), explicit: true };
  }
  return { port: DEFAULT_PORT, explicit: false };
}

const { port: startPort, explicit } = parseArgs(process.argv.slice(2));

// --- static file server -------------------------------------------------
const serverHandler = (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found: ' + p); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
};

let currentServer = null;
function listen(port, attemptsLeft) {
  const server = http.createServer(serverHandler);
  currentServer = server;
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      if (explicit) {
        fail(`port ${port} is already in use. Pass --port <n> or set PORT to a free port.`);
      }
      if (attemptsLeft <= 1) {
        fail(`no free port in ${startPort}..${startPort + MAX_ATTEMPTS - 1}. Use --port <n> to pick one.`);
      }
      console.log(`port ${port} is in use, trying ${port + 1}...`);
      listen(port + 1, attemptsLeft - 1);
      return;
    }
    fail(`could not start server: ${err.message}`);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Lumen Valley served at http://127.0.0.1:${port}/`);
  });
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    if (currentServer) currentServer.close(() => process.exit(0));
    else process.exit(0);
  });
}

listen(startPort, MAX_ATTEMPTS);
