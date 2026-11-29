import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import rateLimit from "express-rate-limit";
import supertest from "supertest";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const serverSource = () => readFileSync(resolve(process.env.ROUND2_SOURCE_ROOT || process.cwd(), 'server/server.ts'), 'utf8');
function configureProxy(app: express.Express, configured?: string) {
  // server.ts starts listening on import. Execute its exact configuration
  // block with only the app and an isolated environment, without startup.
  const source = serverSource();
  const start = source.indexOf('const app = express();') + 'const app = express();'.length;
  const end = source.indexOf('const PORT', start);
  new Function('app', 'process', source.slice(start, end))(app, { env: { TRUSTED_PROXIES: configured } });
}
function generalSkip() {
  const source = serverSource();
  const helper = source.slice(source.indexOf('function isReportImageRequest'), source.indexOf('const generalLimiter'));
  const expression = source.match(/const generalLimiter = rateLimit\([^\n]*skip: \(req\) => (.*?) \}\);/)?.[1];
  if (!expression) throw new Error('General limiter skip expression not found');
  const code = `${helper}\nreturn (req) => ${expression};`;
  return new Function(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)() as (req: express.Request) => boolean;
}

describe('round2 emergency API identity and image budget', () => {
  it('F020: direct deployment derives identity from the connection', async () => {
    const app = express(); configureProxy(app);
    app.get('/identity', (req, res) => res.json({ ip: req.ip }));
    const response = await supertest(app).get('/identity').set('X-Forwarded-For', '203.0.113.7');
    expect(response.body.ip).not.toBe('203.0.113.7');
    expect(app.get('trust proxy')).toBe(false);
  });
  it('F020: an explicitly configured proxy path supplies the client address', async () => {
    const app = express(); configureProxy(app, 'loopback');
    app.get('/identity', (req, res) => res.json({ ip: req.ip }));
    const response = await supertest(app).get('/identity').set('X-Forwarded-For', '203.0.113.7');
    expect(response.body.ip).toBe('203.0.113.7');
    expect(app.get('trust proxy')).toEqual(['loopback']);
  });
  it('F026: displaying 100 image reads leaves the operational request bucket available', async () => {
    const app = express();
    app.use(rateLimit({ windowMs: 60000, limit: 3, skip: generalSkip() }));
    app.get('/api/reports/:id/image', rateLimit({ windowMs: 60000, limit: 120 }), (_req, res) => res.send('photo'));
    app.post('/api/sos', (_req, res) => res.sendStatus(201));
    for (let i = 0; i < 100; i++) expect((await supertest(app).get(`/api/reports/r${i}/image`)).status).toBe(200);
    expect((await supertest(app).post('/api/sos')).status).toBe(201);
  });
  it('F026: only actual image GET paths use the separate budget', () => {
    const skip = generalSkip();
    const request = (path: string, method = 'GET') => ({ path, method, query: {} }) as express.Request;
    expect(skip(request('/api/reports/r1/image'))).toBe(true);
    for (const path of ['/api/reports', '/api/sos', '/api/reports/r1/image/other']) expect(skip(request(path))).toBe(false);
    expect(skip(request('/api/reports/r1/image', 'POST'))).toBe(false);
  });
});
