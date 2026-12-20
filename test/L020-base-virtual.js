// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged. Expected
// outcomes are OPA v1.23.0's; a row is written as [its expressions' values, its bindings].

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rowsOf = (arg) => JSON.parse(rego(arg)).map((row) => [row.expressions.map((e) => e.value), row.bindings ?? {}]);
const failureOf = (arg) => {
  try {
    rego(arg);
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
  return null;
};

test('base and rules merge at every depth', () => {
  const arg = { modules: ['package test\na.b := 9\n'], query: 'data.test = x', data: '{"test":{"a":{"c":2},"z":3}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"a":{"b":9,"c":2},"z":3}}]]');
});

test('the merge three levels down', () => {
  const arg = { modules: ['package test\na.b.c := 9\n'], query: 'data.test.a = x', data: '{"test":{"a":{"b":{"d":2},"e":3}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"b":{"c":9,"d":2},"e":3}}]]');
});

test('a generated object merges with the base object under it', () => {
  const arg = { modules: ['package test\np.a := 1\n'], query: 'data.test.p = x', data: '{"test":{"p":{"b":2}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"a":1,"b":2}}]]');
});

test('an undefined rule leaves the base value standing', () => {
  const arg = { modules: ['package test\np.a := 1 if { false }\n'], query: 'data.test.p = x', data: '{"test":{"p":{"b":6}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"b":6}}]]');
  assert.equal(JSON.stringify(rowsOf({ ...arg, query: 'data.test.p.a = x' })), '[]');
});

test('a virtual scalar stands beside the base object', () => {
  const arg = { modules: ['package test\np.b := 5\n'], query: 'data.test.p = x', data: '{"test":{"p":{"a":{"x":1}}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"a":{"x":1},"b":5}}]]');
  assert.equal(JSON.stringify(rowsOf({ ...arg, query: 'data.test.p.a.x = x' })), '[[[true],{"x":1}]]');
});

test('a number segment reads the base object by its text', () => {
  const modules = ['package test\np[2] := 3 if { false }\n'];
  const data = '{"test":{"p":{"1":"base"}}}';
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p[1] = x', data })), '[[[true],{"x":"base"}]]');
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p[2] = x', data })), '[]');
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p = x', data })), '[[[true],{"x":{"1":"base"}}]]');
});

test('a variable ranges over base and virtual keys together', () => {
  const arg = { modules: ['package test\nb := 2\n'], query: 'data.test[x] = v', data: '{"test":{"a":1}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"v":1,"x":"a"}],[[true],{"v":2,"x":"b"}]]');
});

test('a base array stands beside the rules', () => {
  const modules = ['package test\np := 1\n'];
  const data = '{"test":{"arr":[1,2]}}';
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test = x', data })), '[[[true],{"x":{"arr":[1,2],"p":1}}]]');
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.arr[1] = x', data })), '[[[true],{"x":2}]]');
});

test('an empty package over base data', () => {
  const arg = { modules: ['package a.b\n\n# this module is empty\n'], query: 'data.a.b = x', data: '{"a":{"b":{"c":1}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"c":1}}]]');
});

// Where a rule's path already holds a base value (or sits under a non-object one), OPA refuses the program
// at compile time, whatever the rule's kind or body; the merge is for base data beside or below that path.
test('a complete object rule over a base object at its path is refused', () => {
  assert.equal(failureOf({ modules: ['package test\np := {"a": 1}\n'], query: 'data.test.p = x', data: '{"test":{"p":{"b":2}}}' }), 'rego_compile_error: conflicting rule for data path test/p found');
});

test('a complete scalar rule over a base scalar at its path is refused', () => {
  assert.equal(failureOf({ modules: ['package test\np := 5\n'], query: 'data.test.p = x', data: '{"test":{"p":6}}' }), 'rego_compile_error: conflicting rule for data path test/p found');
});

test('a rule under a base scalar is refused', () => {
  assert.equal(failureOf({ modules: ['package test\np.a := 1\n'], query: 'data.test.p = x', data: '{"test":{"p":5}}' }), 'rego_compile_error: conflicting rule for data path test/p/a found');
});

test('a partial object rule over a base object at its path is refused', () => {
  assert.equal(failureOf({ modules: ['package test\np[k] := 1 if { k = "a" }\n'], query: 'data.test.p = x', data: '{"test":{"p":{"b":2}}}' }), 'rego_compile_error: conflicting rule for data path test/p found');
});

test('an undefined rule over a base value at its path is still refused', () => {
  assert.equal(failureOf({ modules: ['package test\np := 1 if { false }\n'], query: 'data.test.p = x', data: '{"test":{"p":5}}' }), 'rego_compile_error: conflicting rule for data path test/p found');
});

test('a default rule over a base value at its path is refused', () => {
  assert.equal(failureOf({ modules: ['package test\ndefault p := 7\np := 1 if { false }\n'], query: 'data.test.p = x', data: '{"test":{"p":5}}' }), 'rego_compile_error: conflicting rule for data path test/p found');
});

test('a set rule over a base value at its path is refused', () => {
  assert.equal(failureOf({ modules: ['package test\np contains 1\n'], query: 'data.test.p = x', data: '{"test":{"p":[9]}}' }), 'rego_compile_error: conflicting rule for data path test/p found');
});

test('a partial object rule merges with base data beside its path', () => {
  const arg = { modules: ['package test\np.q[k] := 1 if { k = "a" }\n'], query: 'data.test.p = x', data: '{"test":{"p":{"z":9}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"q":{"a":1},"z":9}}]]');
  assert.equal(JSON.stringify(rowsOf({ ...arg, query: 'data.test.p[x] = v' })), '[[[true],{"v":9,"x":"z"}],[[true],{"v":{"a":1},"x":"q"}]]');
});

test('a partial object rule over a base object at its own path is refused', () => {
  assert.equal(failureOf({ modules: ['package test\np.q[k] := 1 if { k = "a" }\n'], query: 'data.test.p.q = x', data: '{"test":{"p":{"q":{"b":2}}}}' }), 'rego_compile_error: conflicting rule for data path test/p/q found');
});

test('a virtual object stands where the base holds an array', () => {
  const arg = { modules: ['package test\np.a := 1\n'], query: 'data.test.p = x', data: '{"test":{"p":[1,2]}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"a":1}}]]');
});

test('a ref-head partial object merges with base data beside it', () => {
  const arg = { modules: ['package test\np.q[x].r := 3 if { x = "b" }\n'], query: 'data.test.p = v', data: '{"test":{"p":{"z":9}}}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"v":{"q":{"b":{"r":3}},"z":9}}]]');
  assert.equal(JSON.stringify(rowsOf({ ...arg, query: 'data.test.p.q.b.r = v' })), '[[[true],{"v":3}]]');
});

test('a variable above a ref-head subtree, base data beside it', () => {
  const modules = ['package test\np.q[x].r := 1 if { x = "a" }\np.q[x].r := 2 if { x = "a" }\np.q[x].r := 3 if { x = "b" }\n'];
  const data = '{"test":{"z":9}}';
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test[k].q.b.r = v', data })), '[[[true],{"k":"p","v":3}]]');
  assert.equal(failureOf({ modules, query: 'data.test[k] = v', data }), 'eval_conflict_error: object keys must be unique');
});

test('the whole of data, base and rules together', () => {
  const modules = ['package a.b\n\n# this module is empty\n', 'package x\np := data.a.b\n'];
  const arg = { modules, query: 'data = x', data: '{}' };
  assert.equal(JSON.stringify(rowsOf(arg)), '[[[true],{"x":{"a":{"b":{}},"x":{"p":{}}}}]]');
});
