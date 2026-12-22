// The reports site on this computer, with made-up accounts: npx tsx reports/dev.ts, then http://localhost:4390.
// It lets everyone in because it answers only this computer, and there's nothing real in it.
import http from 'node:http';
import { handleReports } from './src/app.ts';
import { sampleDb } from './sample.ts';

const db = sampleDb(Date.now());
const memory = {}; // as on the real site: Overview reads only what's new (src/data.ts, OverviewMemory)
http
  .createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers: Record<string, string> = { ...(req.headers.origin ? { Origin: req.headers.origin } : {}), ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}) };
    const response = await handleReports(new Request(`http://localhost:4390${req.url}`, { method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }), { db, staging: true, now: Date.now(), allowed: async () => true, memory });
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(4390, '127.0.0.1', () => console.log('http://localhost:4390'));
