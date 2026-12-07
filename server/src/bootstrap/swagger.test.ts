import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { describe, expect, it } from 'vitest';
import { TrackingReadService } from '../modules/tracking/tracking-read.service';
import { TrackingController } from '../modules/tracking/tracking.controller';
import { WorkOrdersController } from '../modules/work-orders/work-orders.controller';
import { WorkOrdersService } from '../modules/work-orders/work-orders.service';
import { isSwaggerEnabled } from './swagger';

@Module({
  controllers: [TrackingController, WorkOrdersController],
  providers: [
    { provide: TrackingReadService, useValue: {} },
    { provide: WorkOrdersService, useValue: {} },
  ],
})
class WebResponseTestModule {}

describe('isSwaggerEnabled', () => {
  it('on outside production', () => {
    expect(isSwaggerEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(isSwaggerEnabled({ NODE_ENV: 'test' })).toBe(true);
    expect(isSwaggerEnabled({})).toBe(true);
  });

  it('off in production unless SWAGGER_ENABLED=true', () => {
    expect(isSwaggerEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(isSwaggerEnabled({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' })).toBe(true);
  });

  it('SWAGGER_ENABLED=false turns it off anywhere', () => {
    expect(isSwaggerEnabled({ NODE_ENV: 'development', SWAGGER_ENABLED: 'false' })).toBe(false);
  });
});

it('documents the success response schemas of Tracking and Work Orders', async () => {
  const app = await NestFactory.create(WebResponseTestModule, { abortOnError: false, logger: false });
  app.setGlobalPrefix('api');

  try {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().build());
    const schemaOf = (path: string) => {
      const response = doc.paths[path]?.get?.responses?.['200'];
      return response && 'content' in response ? response.content?.['application/json']?.schema : undefined;
    };

    expect(schemaOf('/api/tracking/positions')).toMatchObject({
      required: ['data', 'total', 'fixActiveSeconds'],
      properties: { data: { items: { properties: { lat: { nullable: true, type: 'number' } } } } },
    });
    expect(schemaOf('/api/tracking/devices/{id}/history')).toMatchObject({
      properties: {
        segments: { items: { items: { minItems: 2, maxItems: 2 } } },
        timeline: { items: { oneOf: [
          { properties: { kind: { enum: ['stop'] } } },
          { properties: { kind: { enum: ['gap'] } } },
        ] } },
      },
    });
    expect(schemaOf('/api/work-orders')).toMatchObject({
      required: ['data', 'page', 'pageSize', 'total'],
      properties: { data: { items: { properties: { booking: { properties: { detail: { enum: [false] } } } } } } },
    });
    expect(schemaOf('/api/work-orders/{id}')).toMatchObject({
      properties: { booking: { oneOf: [
        { properties: { detail: { enum: [false] } } },
        { properties: { detail: { enum: [true] } } },
      ] } },
    });
    expect(schemaOf('/api/work-orders/{id}/events')).toMatchObject({
      properties: { data: { items: { properties: { occurredAt: { format: 'date-time' }, detail: {} } } } },
    });
    expect(schemaOf('/api/work-orders/{id}/cameras')).toMatchObject({
      properties: { data: { items: { properties: { deviceCode: { nullable: true, type: 'string' } } } } },
    });
  } finally {
    await app.close();
  }
});
