import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRateSource } from '../server/utils/rate-source.ts'

test('uses the socket address by default and for an untrusted peer', () => {
  assert.equal(resolveRateSource('192.0.2.5', '198.51.100.9'), '192.0.2.5')
  assert.equal(resolveRateSource('192.0.2.5', '198.51.100.9', '127.0.0.1'), '192.0.2.5')
})

test('accepts one validated client address through a configured trusted proxy', () => {
  assert.equal(resolveRateSource('::ffff:127.0.0.1', '2001:0db8:0000::13', '127.0.0.1'), '2001:db8::13')
  assert.equal(resolveRateSource('127.0.0.1', '198.51.100.9, 203.0.113.5', '127.0.0.1'), '127.0.0.1')
  assert.equal(resolveRateSource('127.0.0.1', '', '127.0.0.1'), '127.0.0.1')
})
