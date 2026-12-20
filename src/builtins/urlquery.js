// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in
// DESIGN.md "Leaves".
//
// OPA's four are Go's url.QueryEscape, url.QueryUnescape, url.Values.Encode and url.ParseQuery over the
// string's UTF-8 bytes. QueryEscape keeps the unreserved bytes (letters, digits, "-", "_", ".", "~"), writes a
// space as "+", and percent-escapes every other byte with uppercase hex. QueryUnescape reads "+" back as a
// space and "%XX" (either hex case) as its byte; a "%" without two hex digits behind it is Go's EscapeError,
// `invalid URL escape "%zz"`, the escape Go-quoted. The unescaped bytes become a string as Go's JSON output
// reads them: valid UTF-8 kept, every other byte one U+FFFD.
//
// encode_object builds url.Values from the object: keys sorted bytewise, each key's values in the order the
// object gives them (an array's own order, a set's sorted order), every key and value QueryEscaped, joined
// "k=v" with "&". A key that is not a string, an array or set element that is not a string, and a value that
// is none of string, array or set are OPA's refusals: "object keys must be strings", "array elements must be
// strings", "set elements must be strings", "object values must be strings, arrays, or sets".
//
// decode_object is url.ParseQuery: parts split on "&", a part holding ";" refuses the whole query with
// "invalid semicolon separator in query" (and that refusal stands over an escape error, as Go's does), empty
// parts are skipped, a part splits at its first "=" (no "=" means an empty value), key and value are
// QueryUnescaped, and repeated keys gather their values in order. The first escape error refuses the query
// when no semicolon does.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { arrayOf, isArray, isSet, objectOf } from '../core/value.js';

const HEX = '0123456789ABCDEF';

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

// Go's utf8 accept ranges (as in L070): a first byte's row gives the second byte's range, the size and mask.
const ACCEPT = [
  [0xc2, 0xdf, 0x80, 0xbf, 2, 0x1f], [0xe0, 0xe0, 0xa0, 0xbf, 3, 0x0f], [0xe1, 0xec, 0x80, 0xbf, 3, 0x0f],
  [0xed, 0xed, 0x80, 0x9f, 3, 0x0f], [0xee, 0xef, 0x80, 0xbf, 3, 0x0f], [0xf0, 0xf0, 0x90, 0xbf, 4, 0x07],
  [0xf1, 0xf3, 0x80, 0xbf, 4, 0x07], [0xf4, 0xf4, 0x80, 0x8f, 4, 0x07],
];

/** The string of `bytes` read as Go reads a byte string: valid UTF-8 kept, every other byte one U+FFFD. */
function stringOf(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCodePoint(b0);
      i += 1;
      continue;
    }
    const row = ACCEPT.find(([lo, hi]) => b0 >= lo && b0 <= hi);
    let cp = 0xfffd;
    let size = 1;
    if (row !== undefined) {
      const [, , lo, hi, want, mask] = row;
      if (i + want <= bytes.length && bytes[i + 1] >= lo && bytes[i + 1] <= hi) {
        cp = b0 & mask;
        size = want;
        for (let k = 1; k < want; k += 1) {
          if ((bytes[i + k] & 0xc0) !== 0x80) {
            cp = 0xfffd;
            size = 1;
            break;
          }
          cp = (cp << 6) | (bytes[i + k] & 0x3f);
        }
      }
    }
    out += String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

/** Go's url.QueryEscape of the string `s`. */
function queryEscape(s) {
  let out = '';
  for (const b of utf8Bytes(s)) {
    const unreserved = (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || (b >= 48 && b <= 57)
      || b === 45 || b === 95 || b === 46 || b === 126;
    if (unreserved) out += String.fromCodePoint(b);
    else if (b === 32) out += '+';
    else out += `%${HEX[b >> 4]}${HEX[b & 15]}`;
  }
  return out;
}

/** Go's strconv.Quote of the raw bytes `bytes`: valid runes quoted as text, invalid bytes as \xNN. */
function quoteBytes(bytes) {
  let out = '"';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += quote(String.fromCodePoint(b0)).slice(1, -1);
      i += 1;
      continue;
    }
    const row = ACCEPT.find(([lo, hi]) => b0 >= lo && b0 <= hi);
    let rune = null;
    if (row !== undefined) {
      const [, , lo, hi, want, mask] = row;
      if (i + want <= bytes.length && bytes[i + 1] >= lo && bytes[i + 1] <= hi) {
        let cp = b0 & mask;
        let ok = true;
        for (let k = 1; k < want; k += 1) {
          if ((bytes[i + k] & 0xc0) !== 0x80) {
            ok = false;
            break;
          }
          cp = (cp << 6) | (bytes[i + k] & 0x3f);
        }
        if (ok) rune = { cp, size: want };
      }
    }
    if (rune === null) {
      out += `\\x${b0.toString(16).padStart(2, '0')}`;
      i += 1;
    } else {
      out += quote(String.fromCodePoint(rune.cp)).slice(1, -1);
      i += rune.size;
    }
  }
  return `${out}"`;
}

/** Go's url.QueryUnescape over `src` bytes: {bytes}, or {escape: the offending bytes} of its EscapeError. */
function queryUnescape(src) {
  const nibble = (b) => {
    if (b >= 48 && b <= 57) return b - 48;
    if (b >= 97 && b <= 102) return b - 87;
    if (b >= 65 && b <= 70) return b - 55;
    return -1;
  };
  const bytes = [];
  for (let i = 0; i < src.length; i += 1) {
    const b = src[i];
    if (b === 43) {
      bytes.push(32);
    } else if (b === 37) {
      const hi = i + 2 < src.length ? nibble(src[i + 1]) : -1;
      const lo = i + 2 < src.length ? nibble(src[i + 2]) : -1;
      if (hi < 0 || lo < 0) return { escape: src.slice(i, i + 3) };
      bytes.push((hi << 4) | lo);
      i += 2;
    } else {
      bytes.push(b);
    }
  }
  return { bytes };
}

function encode([value], { name }) {
  return queryEscape(operandOf(name, 1, value, 'string'));
}

function decode([value], { name }) {
  const result = queryUnescape(utf8Bytes(operandOf(name, 1, value, 'string')));
  if (result.escape !== undefined) {
    throw builtinError(name, `invalid URL escape ${quoteBytes(result.escape)}`);
  }
  return stringOf(result.bytes);
}

function encodeObject([value], { name }) {
  operandOf(name, 1, value, 'object');
  const pairs = [];
  for (const [key, v] of value.entries()) {
    if (typeof key !== 'string') throw builtinError(name, 'object keys must be strings');
    if (typeof v === 'string') {
      pairs.push(`${queryEscape(key)}=${queryEscape(v)}`);
    } else if (isArray(v) || isSet(v)) {
      const elements = isArray(v) ? v : v.values();
      for (const elem of elements) {
        if (typeof elem !== 'string') {
          throw builtinError(name, isArray(v) ? 'array elements must be strings' : 'set elements must be strings');
        }
        pairs.push(`${queryEscape(key)}=${queryEscape(elem)}`);
      }
    } else {
      throw builtinError(name, 'object values must be strings, arrays, or sets');
    }
  }
  return pairs.join('&');
}

function decodeObject([value], { name }) {
  const text = operandOf(name, 1, value, 'string');
  const gathered = new Map();
  let failure = null;
  for (const part of text.split('&')) {
    if (part.includes(';')) {
      failure = 'invalid semicolon separator in query';
      continue;
    }
    if (part === '') continue;
    const eq = part.indexOf('=');
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const rawValue = eq === -1 ? '' : part.slice(eq + 1);
    const key = queryUnescape(utf8Bytes(rawKey));
    const val = key.escape === undefined ? queryUnescape(utf8Bytes(rawValue)) : key;
    if (val.escape !== undefined) {
      if (failure === null) failure = `invalid URL escape ${quoteBytes(val.escape)}`;
      continue;
    }
    const k = stringOf(key.bytes);
    if (!gathered.has(k)) gathered.set(k, []);
    gathered.get(k).push(stringOf(val.bytes));
  }
  if (failure !== null) throw builtinError(name, failure);
  return objectOf([...gathered.entries()].map(([k, vs]) => [k, arrayOf(vs)]));
}

defineBuiltin('urlquery.encode', { fn: encode });
defineBuiltin('urlquery.decode', { fn: decode });
defineBuiltin('urlquery.encode_object', { fn: encodeObject });
defineBuiltin('urlquery.decode_object', { fn: decodeObject });
