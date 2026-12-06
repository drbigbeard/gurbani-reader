// Review tool only: serves read-only SQL from the reading database to the dev preview on this
// computer, so the real screens can be looked at in a browser with real data. Not part of the app.
// Usage: node scripts/dev-db-bridge.mjs <database file> [port] [allowed origin]
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
const [file, port = '5612', origin = 'http://localhost:5611'] = process.argv.slice(2);
const db = new DatabaseSync(file, { readOnly: true });
createServer((req, res) => {
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method !== 'POST') { res.writeHead(204).end(); return; }
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    try {
      const { sql, params = [] } = JSON.parse(body);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ values: db.prepare(sql).all(...params) }));
    } catch (error) { res.writeHead(500).end(String(error)); }
  });
}).listen(Number(port), '127.0.0.1', () => console.log(`bridge on ${port}`));
