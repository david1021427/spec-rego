// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object. Expected outcomes are OPA
// v1.23.0's (Go's net/url).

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

test('urlquery.encode is Go\'s QueryEscape', () => {
  is('urlquery.encode("a=b+1")', '"a%3Db%2B1"');
  is('urlquery.encode("")', '""');
  is('urlquery.encode("a b")', '"a+b"');
  is('urlquery.encode("AZaz09-_.~")', '"AZaz09-_.~"');
  is('urlquery.encode("$&+,/:;=?@")', '"%24%26%2B%2C%2F%3A%3B%3D%3F%40"');
  is('urlquery.encode("é")', '"%C3%A9"');
  is('urlquery.encode("100%")', '"100%25"');
  is('urlquery.encode("\\n")', '"%0A"');
});

test('urlquery.decode is Go\'s QueryUnescape', () => {
  is('urlquery.decode("a%3Db%2B1")', '"a=b+1"');
  is('urlquery.decode("a+b")', '"a b"');
  is('urlquery.decode("%2f%2F")', '"//"');
  is('urlquery.decode("%C3%A9")', '"é"');
  is('urlquery.decode("")', '""');
  is('urlquery.decode("%ff")', '"\ufffd"');
  fails('urlquery.decode("%zz")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%zz"');
  fails('urlquery.decode("%2")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%2"');
  fails('urlquery.decode("%")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%"');
  fails('urlquery.decode("a%2g")', 'eval_builtin_error', 'urlquery.decode: invalid URL escape "%2g"');
});

test('urlquery.encode_object sorts keys and repeats multi-values', () => {
  is('urlquery.encode_object({})', '""');
  is('urlquery.encode_object({"a": "b", "c": "d"})', '"a=b&c=d"');
  is('urlquery.encode_object({"c": "d", "a": "b"})', '"a=b&c=d"');
  is('urlquery.encode_object({"a": "c=b+1"})', '"a=c%3Db%2B1"');
  is('urlquery.encode_object({"a": ["b+1", "c+2"]})', '"a=b%2B1&a=c%2B2"');
  is('urlquery.encode_object({"a": {"b+1"}})', '"a=b%2B1"');
  is('urlquery.encode_object({"a": {"c", "b"}})', '"a=b&a=c"');
  is('urlquery.encode_object({"a b": "c d"})', '"a+b=c+d"');
  is('urlquery.encode_object({"a": []})', '""');
  is('urlquery.encode_object(input)', '"a=1"', '{"a": "1"}');
});

test('urlquery.encode_object refuses non-string shapes', () => {
  fails('urlquery.encode_object({input.k: "x"})', 'eval_builtin_error',
    'urlquery.encode_object: object keys must be strings', '{"k": 1}');
  fails('urlquery.encode_object(input)', 'eval_builtin_error',
    'urlquery.encode_object: array elements must be strings', '{"a": [1]}');
  fails('urlquery.encode_object(input)', 'eval_builtin_error',
    'urlquery.encode_object: object values must be strings, arrays, or sets', '{"a": 1}');
  fails('urlquery.encode_object(input)', 'eval_type_error',
    'urlquery.encode_object: operand 1 must be object but got array', '[]');
});

test('urlquery.decode_object is Go\'s ParseQuery', () => {
  is('urlquery.decode_object("a=value_a1&b=value_b&a=value_a2")',
    '{"a":["value_a1","value_a2"],"b":["value_b"]}');
  is('urlquery.decode_object("a=value_a1&b")', '{"a":["value_a1"],"b":[""]}');
  is('urlquery.decode_object("")', '{}');
  is('urlquery.decode_object("a=1&&b=2&")', '{"a":["1"],"b":["2"]}');
  is('urlquery.decode_object("a=b=c")', '{"a":["b=c"]}');
  is('urlquery.decode_object("=v")', '{"":["v"]}');
  is('urlquery.decode_object("a+b=c+d")', '{"a b":["c d"]}');
  is('urlquery.decode_object("%61=%62")', '{"a":["b"]}');
  fails('urlquery.decode_object("a=1;b=2")', 'eval_builtin_error',
    'urlquery.decode_object: invalid semicolon separator in query');
  fails('urlquery.decode_object("a=%zz")', 'eval_builtin_error',
    'urlquery.decode_object: invalid URL escape "%zz"');
  fails('urlquery.decode_object("%zz=1&a=1;b=2")', 'eval_builtin_error',
    'urlquery.decode_object: invalid semicolon separator in query');
  fails('urlquery.decode_object("a=1;b=2&c=%zz")', 'eval_builtin_error',
    'urlquery.decode_object: invalid semicolon separator in query');
});

test('a non-string operand is a type error', () => {
  fails('urlquery.encode(input)', 'eval_type_error',
    'urlquery.encode: operand 1 must be string but got number', '1');
  fails('urlquery.decode_object(input)', 'eval_type_error',
    'urlquery.decode_object: operand 1 must be string but got boolean', 'true');
});
