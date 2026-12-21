import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMagicPacket, parseMac } from '../src/wol.js';

test('parseMac accepts colon and hyphen separated MAC addresses', () => {
  const b1 = parseMac('AA:BB:CC:DD:EE:FF');
  const b2 = parseMac('aa-bb-cc-dd-ee-ff');
  assert.equal(b1.length, 6);
  assert.deepEqual(b1, b2);
  assert.deepEqual([...b1], [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
});

test('parseMac rejects invalid MAC formats', () => {
  assert.throws(() => parseMac('AA:BB:CC:DD:EE'));
  assert.throws(() => parseMac('ZZ:BB:CC:DD:EE:FF'));
  assert.throws(() => parseMac(''));
});

test('buildMagicPacket generates exact 102-byte WoL payload', () => {
  const packet = buildMagicPacket('11:22:33:44:55:66');
  assert.equal(packet.length, 102);

  for (let i = 0; i < 6; i++) {
    assert.equal(packet[i], 0xff);
  }
  const mac = Buffer.from([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
  for (let rep = 0; rep < 16; rep++) {
    const slice = packet.subarray(6 + rep * 6, 6 + (rep + 1) * 6);
    assert.deepEqual(slice, mac);
  }
});
