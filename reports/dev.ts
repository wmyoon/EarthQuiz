// The reports site on this computer, with made-up accounts: npx tsx reports/dev.ts, then http://localhost:4390.
// It lets everyone in because it answers only this computer, and there's nothing real in it.
import http from 'node:http';
import { handleReports } from './src/app.ts';
import { sampleDb } from './sample.ts';

const db = sampleDb(Date.now());
http
  .createServer(async (req, res) => {
    const response = await handleReports(new Request(`http://localhost:4390${req.url}`, { method: req.method, headers: req.headers.origin ? { Origin: req.headers.origin } : {} }), { db, staging: true, now: Date.now(), allowed: async () => true });
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(4390, '127.0.0.1', () => console.log('http://localhost:4390'));
