import { describe, it, expect } from 'vitest';
import app from '../src/worker/index';

describe('Health Endpoint', () => {
  it('returns HTTP 200', async () => {
    const req = new Request('http://localhost/api/health');
    const res = await app.request(req);
    expect(res.status).toBe(200);
  });

  it('returns correct JSON payload', async () => {
    const req = new Request('http://localhost/api/health');
    const res = await app.request(req);
    const json = await res.json() as { status: string; app: string; version: string };

    expect(json).toEqual({
      status: 'ok',
      app: 'HeaderVane',
      version: '1.0.0'
    });
  });

  it('returns Content-Type application/json', async () => {
    const req = new Request('http://localhost/api/health');
    const res = await app.request(req);
    expect(res.headers.get('content-type')).toContain('application/json');
  });
});