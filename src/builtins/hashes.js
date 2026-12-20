// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's three hash the string's UTF-8 bytes with Go's crypto/md5, crypto/sha1 and crypto/sha256 and write the
// digest in lowercase hex. The three are written here from their specifications (RFC 1321, FIPS 180-4) over
// 32-bit words: JavaScript's bitwise operators already work in 32 bits, and additions are cut back with
// `>>> 0` (a sum of a few words stays exact in a double before the cut). MD5 pads little-endian with the
// 64-bit bit length; SHA-1 and SHA-256 pad big-endian. `digest(algorithm, bytes)` is the shared core the
// HMAC leaf builds on.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const HEX = '0123456789abcdef';

/** The UTF-8 bytes of the well-formed string `s`. */
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

/** `bytes` padded Merkle–Damgård style: 0x80, zeros to 56 mod 64, then the 64-bit bit length (`little` for MD5). */
function padded(bytes, little) {
  const out = [...bytes, 0x80];
  while (out.length % 64 !== 56) out.push(0);
  const bits = BigInt(bytes.length) * 8n;
  for (let i = 0; i < 8; i += 1) {
    const shift = BigInt(little ? i * 8 : 56 - i * 8);
    out.push(Number((bits >> shift) & 0xffn));
  }
  return out;
}

/** The 16 words of the block at `off`, little-endian when `little`, big-endian otherwise. */
function blockWords(data, off, little) {
  const words = [];
  for (let i = 0; i < 16; i += 1) {
    const j = off + i * 4;
    words.push(little
      ? (data[j] | (data[j + 1] << 8) | (data[j + 2] << 16) | (data[j + 3] << 24)) >>> 0
      : ((data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]) >>> 0);
  }
  return words;
}

/** The digest bytes of the state words, little-endian when `little`. */
function stateBytes(state, little) {
  const out = [];
  for (const word of state) {
    for (let i = 0; i < 4; i += 1) out.push((word >>> (little ? i * 8 : 24 - i * 8)) & 0xff);
  }
  return Uint8Array.from(out);
}

const MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** MD5's round function and message index for step `i` over the state [a, b, c, d]. */
function md5Step(i, [, b, c, d]) {
  if (i < 16) return [(b & c) | (~b & d), i];
  if (i < 32) return [(d & b) | (~d & c), (5 * i + 1) % 16];
  if (i < 48) return [b ^ c ^ d, (3 * i + 5) % 16];
  return [c ^ (b | ~d), (7 * i) % 16];
}

function md5(bytes) {
  const data = padded(bytes, true);
  let state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let off = 0; off < data.length; off += 64) {
    const m = blockWords(data, off, true);
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i += 1) {
      const [f, g] = md5Step(i, [a, b, c, d]);
      const sum = (a + f + MD5_K[i] + m[g]) >>> 0;
      [a, b, c, d] = [d, (b + rotl(sum, MD5_S[i])) >>> 0, b, c];
    }
    state = state.map((word, i) => (word + [a, b, c, d][i]) >>> 0);
  }
  return stateBytes(state, true);
}

function sha1(bytes) {
  const data = padded(bytes, false);
  let state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let off = 0; off < data.length; off += 64) {
    const w = blockWords(data, off, false);
    for (let i = 16; i < 80; i += 1) w.push(rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1));
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i += 1) {
      const round = Math.floor(i / 20);
      const f = round === 0 ? (b & c) | (~b & d) : round === 2 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6][round];
      const sum = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      [a, b, c, d, e] = [sum, a, rotl(b, 30), c, d];
    }
    state = state.map((word, i) => (word + [a, b, c, d, e][i]) >>> 0);
  }
  return stateBytes(state, false);
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256(bytes) {
  const data = padded(bytes, false);
  let state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bigSigma0 = (x) => rotr(x, 2) ^ rotr(x, 13) ^ rotr(x, 22);
  const bigSigma1 = (x) => rotr(x, 6) ^ rotr(x, 11) ^ rotr(x, 25);
  const smallSigma0 = (x) => rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
  const smallSigma1 = (x) => rotr(x, 17) ^ rotr(x, 19) ^ (x >>> 10);
  for (let off = 0; off < data.length; off += 64) {
    const w = blockWords(data, off, false);
    for (let i = 16; i < 64; i += 1) {
      w.push((smallSigma1(w[i - 2]) + w[i - 7] + smallSigma0(w[i - 15]) + w[i - 16]) >>> 0);
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + bigSigma1(e) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) >>> 0;
      const t2 = (bigSigma0(a) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      [a, b, c, d, e, f, g, h] = [(t1 + t2) >>> 0, a, b, c, (d + t1) >>> 0, e, f, g];
    }
    state = state.map((word, i) => (word + [a, b, c, d, e, f, g, h][i]) >>> 0);
  }
  return stateBytes(state, false);
}

const ALGORITHMS = { md5, sha1, sha256 };

/** The digest (a Uint8Array) of `bytes` under md5, sha1 or sha256. */
export function digest(algorithm, bytes) {
  return ALGORITHMS[algorithm](bytes);
}

function hashWith(algorithm) {
  return ([value], { name }) => {
    const bytes = digest(algorithm, utf8Bytes(operandOf(name, 1, value, 'string')));
    return [...bytes].map((b) => HEX[b >> 4] + HEX[b & 15]).join('');
  };
}

defineBuiltin('crypto.md5', { fn: hashWith('md5') });
defineBuiltin('crypto.sha1', { fn: hashWith('sha1') });
defineBuiltin('crypto.sha256', { fn: hashWith('sha256') });
