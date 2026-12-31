import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedOrigin } from '../../src/lib/origin.ts';

const env = { APP_BASE_URL: 'http://127.0.0.1:3000', NODE_ENV: 'development', PIKO_DEV_ALLOWED_ORIGINS: 'http://localhost:3000,http://192.168.0.10:3000' };
test('development accepts only explicitly configured local origins', () => {
  for (const origin of ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://192.168.0.10:3000']) assert.equal(isAllowedOrigin(origin, env), true);
  for (const origin of [null, 'null', 'http://192.168.0.11:3000', 'http://192.168.0.10:3001', 'https://evil.example']) assert.equal(isAllowedOrigin(origin, env), false);
});
test('production and test ignore development origins and fail closed on missing configuration', () => {
  for (const NODE_ENV of ['production', 'test', undefined]) {
    assert.equal(isAllowedOrigin('http://192.168.0.10:3000', {...env, NODE_ENV}), false);
    assert.equal(isAllowedOrigin(env.APP_BASE_URL, {...env, NODE_ENV}), true);
  }
  for (const APP_BASE_URL of [undefined, '', 'invalid']) assert.equal(isAllowedOrigin(env.APP_BASE_URL, {...env, APP_BASE_URL}), false);
});
test('development extras reject wildcard, public HTTP, credentials and URL paths', () => {
  for (const origin of ['http://example.com', 'http://192.168.0.10:3000/path', 'http://user@192.168.0.10:3000', '*']) assert.equal(isAllowedOrigin(origin, {...env, PIKO_DEV_ALLOWED_ORIGINS:origin}), false);
});
