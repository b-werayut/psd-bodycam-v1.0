import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';

import { th } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import type { Translate } from '@/i18n/LanguageProvider';
import { apiErrorOf, backendMessage, isClientError } from './apiError';

const t: Translate = (key, params) => translate('th', key, params);

function axiosError(status: number, data: unknown) {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError('fail', 'ERR_BAD_REQUEST', config, null, {
    status,
    statusText: '',
    headers: {},
    config,
    data,
  });
}
const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK');

describe('apiErrorOf', () => {
  it('uses the backend body', () => {
    expect(
      apiErrorOf(
        axiosError(409, {
          statusCode: 409,
          code: 'USERNAME_TAKEN',
          message: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว',
          correlationId: 'c1',
        }),
        t,
      ),
    ).toEqual({
      status: 409,
      code: 'USERNAME_TAKEN',
      message: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว',
      correlationId: 'c1',
      details: null,
      isNetwork: false,
    });
  });
  it('carries details from the body', () => {
    const info = apiErrorOf(
      axiosError(409, {
        statusCode: 409,
        code: 'EMPLOYEE_IN_USE',
        message: 'ลบไม่ได้',
        details: { users: 1, jobs: 3 },
      }),
      t,
    );
    expect(info.details).toEqual({ users: 1, jobs: 3 });
  });
  it('network error gives the network message', () => {
    const info = apiErrorOf(networkError(), t);
    expect(info.message).toBe(th['common.error.network']);
    expect(info.isNetwork).toBe(true);
    expect(info.status).toBeNull();
  });
  it('non-JSON body gives the generic message', () => {
    expect(apiErrorOf(axiosError(500, '<html>'), t).message).toBe(th['common.error.generic']);
  });
  it('non-axios error gives the generic message', () => {
    expect(apiErrorOf(new Error('x'), t).message).toBe(th['common.error.generic']);
  });
});

describe('isClientError', () => {
  it('is true only for a 4xx response', () => {
    expect(isClientError(axiosError(400, {}))).toBe(true);
    expect(isClientError(axiosError(403, {}))).toBe(true);
    expect(isClientError(axiosError(499, {}))).toBe(true);
    expect(isClientError(axiosError(500, {}))).toBe(false);
    expect(isClientError(axiosError(503, {}))).toBe(false);
    expect(isClientError(networkError())).toBe(false);
    expect(isClientError(new Error('x'))).toBe(false);
  });
});

describe('apiErrorOf with a validation message array', () => {
  it('joins the string entries and drops the rest', () => {
    const info = apiErrorOf(axiosError(400, { message: ['ต้องกรอกชื่อ', 7, 'ต้องกรอกอีเมล'] }), t);
    expect(info.message).toBe('ต้องกรอกชื่อ · ต้องกรอกอีเมล');
    expect(info.status).toBe(400);
    expect(info.code).toBeNull();
    expect(info.correlationId).toBeNull();
    expect(info.details).toBeNull();
  });

  it('falls back to the generic message for an array with no strings', () => {
    expect(apiErrorOf(axiosError(400, { message: [1, null] }), t).message).toBe(
      th['common.error.generic'],
    );
  });
});

describe('backendMessage', () => {
  it('reads a plain string message', () => {
    expect(backendMessage(axiosError(409, { message: 'ซ้ำ' }))).toBe('ซ้ำ');
  });

  it('joins the string entries of an array message', () => {
    expect(backendMessage(axiosError(400, { message: ['a', 2, 'b'] }))).toBe('a · b');
  });

  it('is null for an array with no strings', () => {
    expect(backendMessage(axiosError(400, { message: [1] }))).toBeNull();
  });

  it('is null for an empty or missing message', () => {
    expect(backendMessage(axiosError(400, { message: '' }))).toBeNull();
    expect(backendMessage(axiosError(400, {}))).toBeNull();
    expect(backendMessage(networkError())).toBeNull();
  });

  it('is null for a non-axios error', () => {
    expect(backendMessage(new Error('x'))).toBeNull();
  });
});
