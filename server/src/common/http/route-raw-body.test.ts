import express, { type ErrorRequestHandler } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { bookingInboundRawBody, BOOKING_INBOUND_PATH, type RawBodyRequest } from './route-raw-body';

function app() {
  const server = express();
  server.all(BOOKING_INBOUND_PATH, bookingInboundRawBody, (req, res) => {
    res.json({ body: (req as RawBodyRequest).rawBody?.toString('utf8') });
  });
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(err.status ?? 500).json({ type: err.type });
  };
  server.use(errors);
  return server;
}

describe('booking raw body middleware', () => {
  it('provides an empty raw buffer when there was no body to parse', async () => {
    const response = await request(app()).post(BOOKING_INBOUND_PATH);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ body: '' });
  });

  it('provides an empty raw buffer for a request that carries no body at all', async () => {
    const response = await request(app()).get(BOOKING_INBOUND_PATH);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ body: '' });
  });

  it('passes non-size parsing errors to the receiving HTTP error handler', async () => {
    const response = await request(app()).post(BOOKING_INBOUND_PATH)
      .set('Content-Encoding', 'unsupported-fixture').send('body');
    expect(response.status).toBe(415);
    expect(response.body).toEqual({ type: 'encoding.unsupported' });
  });
});
