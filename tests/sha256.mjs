import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sha256, sha256Fallback } from '../dist/js/sha256.js';
import { check, finish, projectRoot } from './helpers.mjs';

const encode = (s) => new TextEncoder().encode(s);
const vectors = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
];
for (const [s, expected] of vectors) check(`known vector (${s.length} bytes)`, sha256Fallback(encode(s)) === expected);
for (const size of [1, 2, 3, 7, 31, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 255, 256, 1023, 4096]) {
  const bytes = randomBytes(size), before = Buffer.from(bytes);
  const expected = createHash('sha256').update(bytes).digest('hex');
  check(`binary input ${size}: matches Node crypto`, sha256Fallback(bytes) === expected);
  check(`binary input ${size}: input untouched`, bytes.equals(before));
  check(`binary input ${size}: native path agrees`, await sha256(bytes) === expected);
  const framed = new Uint8Array(size + 12); framed.set(bytes, 5);
  check(`binary input ${size}: offset view`, sha256Fallback(framed.subarray(5, size + 5)) === expected);
  check(`binary input ${size}: ArrayBuffer`, sha256Fallback(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + size)) === expected);
}
const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'dist/data/manifest.json'), 'utf8'));
for (const entry of manifest.datasets) {
  const bytes = readFileSync(path.join(projectRoot, 'dist/data', entry.file));
  check(`bundled ${entry.file}: matches manifest`, sha256Fallback(bytes) === entry.sha256);
}
const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
try {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
  check('no crypto API: asynchronous hash still works', await sha256(encode('abc')) === vectors[1][1]);
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  check('crypto without subtle: asynchronous hash still works', await sha256(encode('abc')) === vectors[1][1]);
} finally {
  if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
  else delete globalThis.crypto;
}
finish('SHA-256 native and HTTP fallback');
