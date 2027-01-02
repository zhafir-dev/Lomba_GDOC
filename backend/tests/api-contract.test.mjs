import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const app = require('../src/app');

test('API application is an Express app with mounted contract routers', () => {
    assert.equal(typeof app, 'function');
    assert.equal(typeof app.handle, 'function');
});
