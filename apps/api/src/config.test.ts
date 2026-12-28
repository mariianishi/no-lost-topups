import { expect, test } from 'vitest';
import { operatorUrl } from './config.js';

test.each<[string, NodeJS.ProcessEnv]>([
  ['without OPERATOR_URL', {}],
  ['with an empty OPERATOR_URL', { OPERATOR_URL: '' }],
])('%s the operator is at http://127.0.0.1:3001', (_name, env) => {
  expect(operatorUrl(env)).toBe('http://127.0.0.1:3001');
});

test('OPERATOR_URL is the address of the operator', () => {
  expect(operatorUrl({ OPERATOR_URL: 'http://127.0.0.1:4001' })).toBe('http://127.0.0.1:4001');
});
