import express, { type NextFunction, type Request, type Response } from 'express';
import { isRecord } from '../validation/record';

export const BOOKING_INBOUND_PATH = '/api/integration/booking/jobs';
export const BOOKING_INBOUND_MAX_BYTES = 262_144;

export type RawBodyRequest = Request<Request['params'], unknown, unknown> & {
  rawBody?: Buffer;
  bodyTooLarge?: boolean;
  _body?: boolean;
};

const rawParser = express.raw({ type: () => true, limit: BOOKING_INBOUND_MAX_BYTES });

export function bookingInboundRawBody(req: RawBodyRequest, res: Response, next: NextFunction): void {
  rawParser(req, res, (err?: unknown) => {
    if (err) {
      if (isRecord(err) && err.type === 'entity.too.large') {
        req.bodyTooLarge = true;
        req._body = true;
        req.body = undefined;
        return next();
      }
      return next(err);
    }
    req._body = true;
    req.rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    next();
  });
}
