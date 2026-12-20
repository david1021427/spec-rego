// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256. Expected outcomes are OPA v1.23.0's (Go's crypto
// hashes over the string's UTF-8 bytes, lowercase hex).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

const VECTORS = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['a', '0cc175b9c0f1b6a831c399e269772661', '86f7e437faa5a7fce15d1ddcb9eaeaea377667b8',
    'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0', 'c12252ceda8be8994d5fa0290a47231c1d16aae3',
    'f7846f55cf23e14eebeab5b4e1550cad5b509e3348fbc4efa3a1413d393cb650'],
  ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b', '32d10c7b8cf96570ca04ce37f2a19d84240d3a89',
    '71c480df93d6ae2f1efad1447c66c9525e316218cf51fc8d9ed832f2daf18b73'],
  ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'd174ab98d277d9f5a5611c2c9f419d9f',
    '761c457bf73b14d27e9e9265c46f4b4dda11f940', 'db4bfcbd4da0cd85a60c3c37d3fbd8805c77f15fc6b1fdfe614ee0a7c8fdb4c0'],
  ['12345678901234567890123456789012345678901234567890123456789012345678901234567890',
    '57edf4a22be3c955ac49da2e2107b67a', '50abf5706a150990a08b2c5ea40fa0e585554732',
    'f371bc4a311f2b009eef952dd83ca80e2b60026c8e935592d0f9c308453c813e'],
  ['lorem ipsum', '80a751fde577028640c419000e33eba6', 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269'],
  ['é✓', '7cb60204e92656d1f47b2d4d1fecfb2c', '44dcf208ec885cd723e88906064a019f56644c02',
    '1e77cb71920ad52885fab06465a5fcf2e5f98c0382aab36202689431b93b9fb3'],
  ['The quick brown fox jumps over the lazy dog', '9e107d9d372bb6826bd81d3542a419d6',
    '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'],
];

test('the three hashes over the standard vectors', () => {
  for (const [input, md5, sha1, sha256] of VECTORS) {
    is(`crypto.md5(${JSON.stringify(input)})`, JSON.stringify(md5));
    is(`crypto.sha1(${JSON.stringify(input)})`, JSON.stringify(sha1));
    is(`crypto.sha256(${JSON.stringify(input)})`, JSON.stringify(sha256));
  }
});

test('a long input crosses block boundaries', () => {
  const long = 'a'.repeat(1000);
  is(`crypto.md5(${JSON.stringify(long)})`, '"cabe45dcc9ae5b66ba86600cca6b8ba8"');
  is(`crypto.sha1(${JSON.stringify(long)})`, '"291e9a6c66994949b57ba5e650361e98fc36b1ba"');
  is(`crypto.sha256(${JSON.stringify(long)})`, '"41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3"');
  const edges = [
    [55, '04364420e25c512fd958a70738aa8f72', 'cef734ba81a024479e09eb5a75b6ddae62e6abf1', 'd5e285683cd4efc02d021a5c62014694958901005d6f71e89e0989fac77e4072'],
    [56, '668a72d5ba17f08e62dabcafad6db14b', '901305367c259952f4e7af8323f480d59f81335b', '04c26261370ee7541549d16dee320c723e3fd14671e66a099afe0a377c16888e'],
    [57, '693037871c4a9d3d8685018905cb530a', '025ecbd5d70f8fb3c5457cd96bab13fda305dc59', 'ae14a2563ccf969d99aca69ce6bb74981f734bbf9f655f73b8f06db68cab5217'],
    [63, '7dc2ca208106a2f703567bdff99d8981', '0ddc4e0cccd9a12850deb5abb0853a4425559fec', '75220b47218278e656f2013bb8f0c455a25eaf01e86c64924e9d48d89776d6f2'],
    [64, 'c1bb4f81d892b2d57947682aeb252456', 'bb2fa3ee7afb9f54c6dfb5d021f14b1ffe40c163', '7ce100971f64e7001e8fe5a51973ecdfe1ced42befe7ee8d5fd6219506b5393c'],
    [65, '1bc932052302d074bdec39795fe00cf6', '78c741ddc482e4cdf8c474a0876347a0905b6233', '9537c5fdf120482f7d58d25e9ed583f52c02b4e304ea814db1633ad565aed7e9'],
    [119, 'ab347a5f68c8a443cfcddc633f12c24f', '4300320394f7ee239bcdce7d3b8bcee173a0cd5c', '000b48d4edf0fa7bee3c6236ecd2785baa5db4eeb8bb54341b029e0d9fa5fb0c'],
    [120, 'fb98667f98096de92620b64f46e1c5b5', 'ceb2821639c4b6dcb10bce0e522ca2e608ce056d', '13f05a0b594787f5ecd315edc96141bd3243203d1b7d4f0836f37308b276ba98'],
  ];
  for (const [n, md5, sha1, sha256] of edges) {
    const s = 'x'.repeat(n);
    is(`crypto.md5(${JSON.stringify(s)})`, JSON.stringify(md5));
    is(`crypto.sha1(${JSON.stringify(s)})`, JSON.stringify(sha1));
    is(`crypto.sha256(${JSON.stringify(s)})`, JSON.stringify(sha256));
  }
});

test('a non-string operand is a type error', () => {
  fails('crypto.md5(input)', 'eval_type_error',
    'crypto.md5: operand 1 must be string but got number', '1');
  fails('crypto.sha256(input)', 'eval_type_error',
    'crypto.sha256: operand 1 must be string but got array', '[]');
});
