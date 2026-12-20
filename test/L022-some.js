// L022-some: `some x, y`: declared locals and their scope. Expected outcomes are OPA v1.23.0's; a row is
// written as [its expressions' values, its bindings], an error as its code and message.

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

test('a declared variable is bound by the literals that follow', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'], query: 'data.test.p = x', input: '{"foos":[2,1,0]}' })), '[[[true],{"x":1}]]');
});

test('the same, with no answer', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\n\np if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'], query: 'data.test.p = x', input: '{"foos":["foo"]}' })), '[]');
});

test('several variables in one declaration', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package t\np := [x, y] if { some x, y; x = 1; y = x + 1 }'], query: 'data.t.p = v' })), '[[[true],{"v":[1,2]}]]');
});

test('a declared variable is visible in the rule head', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package t\np[x] := x if { some x; x = input[_] }'], query: 'data.t.p = v', input: '[3]' })), '[[[true],{"v":{"3":3}}]]');
});

test('a declaration in a comprehension shadows the outer name', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package t\np := [a, b] if { some a; a = 1; b := [a | some a; a = 2][0] }'], query: 'data.t.p = v' })), '[[[true],{"v":[1,2]}]]');
});

test('some … in still iterates, with a pattern', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package t\np := x if { some {"a": x} in input }'], query: 'data.t.p = v', input: '[{"a":5}]' })), '[[[true],{"v":5}]]');
});

test('some k, v in still iterates', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package t\np := [k, v] if { some k, v in input }'], query: 'data.t.p = v', input: '{"a":1}' })), '[[[true],{"v":["a",1]}]]');
});

test('a declared variable nothing uses is a compile error', () => {
  assert.equal(failureOf({ modules: ['package t\np if { some x; true }'], query: 'data.t.p' }), 'rego_compile_error: declared var x unused');
});

test('a variable declared twice is a compile error', () => {
  assert.match(failureOf({ modules: ['package t\np := x if { some x, x; x = 1 }'], query: 'data.t.p' }), /var x declared above/);
});

test('a variable referenced before its declaration is a compile error', () => {
  assert.match(failureOf({ modules: ['package t\np := x if { x = 1; some x }'], query: 'data.t.p' }), /var x referenced above/);
});

test('a declaration of a non-variable is a parse error', () => {
  assert.match(failureOf({ modules: ['package t\np if { some 1 }'], query: 'data.t.p' }), /^rego_parse_error:/);
});

test('the query may declare input, and the name is the variable from there on', () => {
  assert.equal(JSON.stringify(rowsOf({ query: 'some input; input = 1; input' })), '[[[true,1],{"input":1}]]');
});

test('a rule may not declare input', () => {
  assert.equal(failureOf({ modules: ['package t\np := input if { some input; input = 1 }'], query: 'data.t.p' }), 'rego_compile_error: variables must not shadow input (use a different variable name)');
});

test('a declaration of a ref is a parse error', () => {
  assert.match(failureOf({ modules: ['package t\np if { some x.y; x.y = 1 }'], query: 'data.t.p' }), /^rego_parse_error:/);
});

// A call's operands are evaluated with the refs among them first, for user functions as for builtins: a
// variable a ref iterates over is bound for the whole call, left of the ref too.
test('a user function call binds its variable from a ref among its arguments', () => {
  const modules = ['package t\ncheck(a, b) := a == b\np contains x if { some x; check(x, input.arr[x]) }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.t.p = v', input: '{"arr":[10,1,2]}' })), '[[[true],{"v":[1,2]}]]');
});

test('the same, as a query literal', () => {
  const modules = ['package t\ncheck(a, b) := a == b\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'some x; data.t.check(x, input.arr[x])', input: '{"arr":[10,1,2]}' })), '[[[true],{"x":1}],[[true],{"x":2}]]');
});

test('a user function call with an output argument', () => {
  const modules = ['package t\ng(a, b) := a + b\np := y if { some x, y; g(x, input.arr[x], y); y == 4 }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.t.p = v', input: '{"arr":[10,1,2]}' })), '[[[true],{"v":4}]]');
});

test('a user function call assigned, its variable bound by the ref', () => {
  const modules = ['package t\ng(a, b) := a + b\np := y if { some x; y := g(x, input.arr[x]); y == 4 }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.t.p = v', input: '{"arr":[10,1,2]}' })), '[[[true],{"v":4}]]');
});

test('a variable in a pattern argument is bound by the ref beside it', () => {
  const modules = ['package t\ng(a, b) := a[0] + b\np := x if { some x; g([x, 1], input.arr[x]) == 4 }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.t.p = v', input: '{"arr":[10,1,2]}' })), '[[[true],{"v":2}]]');
});

test('a user function call with no answer', () => {
  const modules = ['package t\ng(a, b) := a + b\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'some x; data.t.g(x, input.arr[x]) == 99', input: '{"arr":[10,1,2]}' })), '[]');
});

test('a ref argument binds the variable the comparison reads', () => {
  const modules = ['package t\nf(a) := a * 2\np := x if { some x; f(input.arr[x]) == x }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.t.p = v', input: '{"arr":[0,2,4]}' })), '[[[true],{"v":0}]]');
});

test('a comparison binds its variable from the ref it compares against', () => {
  assert.equal(JSON.stringify(rowsOf({ query: 'some x; x > input.arr[x]', input: '{"arr":[10,0,1]}' })), '[[[true],{"x":1}],[[true],{"x":2}]]');
});
