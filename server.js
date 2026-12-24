import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { example, InputError, requireInput } from './story.js';
import { landscape } from './media.js';
import { Studio } from './studio.js';

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.mp4': 'video/mp4' };

async function sendFile(req, res, path) {
  const { size } = await stat(path);
  res.setHeader('Content-Type', types[extname(path)]);
  res.setHeader('Accept-Ranges', 'bytes');
  let start = 0, end = size - 1;
  if (req.headers.range) {
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
    if (!range || +range[1] >= size || (range[2] && +range[2] < +range[1])) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    start = +range[1];
    if (range[2]) end = Math.min(end, +range[2]);
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length', end - start + 1);
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(path, { start, end }), res);
}

async function body(req) {
  requireInput(req.headers['content-type']?.split(';')[0] === 'application/json', 'Expected JSON.');
  let data = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    data += chunk;
    requireInput(data.length <= 32000, 'Request too large.');
  }
  let value;
  try {
    value = JSON.parse(data);
  } catch (error) {
    if (error instanceof SyntaxError) throw new InputError('Malformed JSON.');
    throw error;
  }
  requireInput(value && typeof value === 'object' && !Array.isArray(value), 'Expected a JSON object.');
  return value;
}

export function serverFor(studio) {
  return createServer(async (req, res) => {
    const json = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
    try {
      const path = req.url.split('?')[0];
      const read = req.method === 'GET' || req.method === 'HEAD';
      if (read && ['/', '/app.js', '/style.css'].includes(path)) {
        return await sendFile(req, res, join(import.meta.dirname, 'public', path === '/' ? 'index.html' : path.slice(1)));
      }
      if (read && path === '/cover.svg') {
        return res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(landscape('#538569', true));
      }
      if (path === '/api/projects') {
        if (read) return json({ projects: studio.projects(), example });
        if (req.method === 'POST') return json(studio.create(await body(req)), 202);
      }
      const route = /^\/api\/projects\/([\da-f-]+)(?:\/(actions|media|jobs)(?:\/([\da-f-]+))?)?$/.exec(path);
      if (route) {
        const [, id, resource, key] = route;
        if (read && !resource) return json(studio.snapshot(id));
        if (read && resource === 'media') {
          const file = studio.file(id, key ?? '');
          if (file) return await sendFile(req, res, file);
        }
        if (read && resource === 'jobs') {
          const job = studio.jobs(id).find(j => j.id === key);
          if (job) return json(job);
        }
        if (req.method === 'POST' && resource === 'actions' && !key) {
          studio.act(id, await body(req));
          return json(studio.snapshot(id));
        }
      }
      return json({ error: 'Not found.' }, 404);
    } catch (error) {
      if (res.destroyed && ['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET'].includes(error.code)) return;
      const expected = error instanceof InputError;
      if (!expected) console.error(error);
      if (res.headersSent) return res.destroy();
      json({ error: expected ? error.message : 'Studio error. See server log.' }, expected ? 400 : 500);
    }
  });
}

if (resolve(process.argv[1]) === import.meta.filename) {
  const studio = new Studio(process.env.STUDIO_DIR || join(import.meta.dirname, 'data'));
  const server = serverFor(studio);
  server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
    console.log(`ShotAgent ready at http://127.0.0.1:${server.address().port}`);
    const stop = studio.startWorker();
    async function shutdown() {
      server.close();
      await stop();
      studio.db.close();
    }
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}
