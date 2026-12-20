// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in
// refs over the rule tree, dynamic dispatch. Expected outcomes are OPA v1.23.0's; a row is written as
// [its expressions' values, its bindings], an error as its code and message.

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

test('a package is the object of its defined rules', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\nb := 2\nc := 3 if { false }\n'], query: 'data.test = x' })), '[[[true],{"x":{"b":2}}]]');
});

test('a nested package extent', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\na.b.c.p := true\n'], query: 'data.test.a = x' })), '[[[true],{"x":{"b":{"c":{"p":true}}}}]]');
});

test('an empty package is an empty object', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package a.b\n\n# this module is empty\n'], query: 'data.a.b = x', data: '{}' })), '[[[true],{"x":{}}]]');
});

test('a set rule and an object rule in an extent', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\ns contains 1\ns contains 2\np[k] := 5 if { k = [1, 2][_] }\n'], query: 'data.test = x' })), '[[[true],{"x":{"p":{"1":5,"2":5},"s":[1,2]}}]]');
});

test('a function is no document, and its caller is', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\ne := f(6)\nf(x) := x\n'], query: 'data.test = x' })), '[[[true],{"x":{"e":6}}]]');
});

test('a package holding only a default function is empty', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\ndefault f(_) := 100\n'], query: 'data.test = x' })), '[[[true],{"x":{}}]]');
});

test('a variable ranges over a flat package', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\np := 1\nq := 2\n'], query: 'data.test[x] = v' })), '[[[true],{"v":1,"x":"p"}],[[true],{"v":2,"x":"q"}]]');
});

test('a variable ranges over a nested package', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\np.q.r := 1\np.q.s := 2\n'], query: 'data.test[x] = v' })), '[[[true],{"v":{"q":{"r":1,"s":2}},"x":"p"}]]');
});

test('a variable at the root ranges over the packages', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\np := 1\n', 'package other\nq := 2\n'], query: 'data[x] = v', data: '{}' })), '[[[true],{"v":{"p":1},"x":"test"}],[[true],{"v":{"q":2},"x":"other"}]]');
});

test('a variable then a ground segment', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\np.q.r := 1\n'], query: 'data.test[x].q = v' })), '[[[true],{"v":{"r":1},"x":"p"}]]');
});

test('dynamic dispatch on a bound variable', () => {
  const modules = ['package animals\ndog := "woof"\ncat := "meow"\n', 'package dynamic\nsound := data.animals[animal]\nanimal := "dog"\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.dynamic.sound = x', data: '{}', input: '{}' })), '[[[true],{"x":"woof"}]]');
});

test('dynamic dispatch on an input segment', () => {
  const modules = ['package animals\na := 1\nb := 2\n', 'package test\np := data.animals[input.k]\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p = x', input: '{"k":"b"}' })), '[[[true],{"x":2}]]');
});

test('a conflict in an extent stops the query', () => {
  assert.match(failureOf({ modules: ['package test\np := 1\np := 2\nq := 3\n'], query: 'data.test = x' }), /^eval_conflict_error: rule data\.test\.p produced conflicting values:/);
});

test('a ground lookup beside a conflict raises nothing', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: ['package test\np := 1\np := 2\nq := 3\n'], query: 'data.test.q = x' })), '[[[true],{"x":3}]]');
});

test('an object lookup beside a conflicting key raises nothing', () => {
  const modules = ['package test\np[k] := 1 if { k = "x" }\np[k] := 2 if { k = "x" }\np[k] := 3 if { k = "y" }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p.y = v' })), '[[[true],{"v":3}]]');
  assert.equal(failureOf({ modules, query: 'data.test.p = x' }), 'eval_conflict_error: object keys must be unique');
});

// A ref-head subtree is answered for the branch the ref asks about, however the segments above it were
// written: a segment that evaluates to a ground key filters the subtree, so a conflict on a sibling branch
// raises nothing; the conflicting branch itself, or the whole subtree, still raises it.
const refHeadModules = ['package test\np.q[x].r := 1 if { x = "a" }\np.q[x].r := 2 if { x = "a" }\np.q[x].r := 3 if { x = "b" }\nf(s) := s\n'];

test('a segment above a ref-head subtree, evaluated from input', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: refHeadModules, query: 'data.test[input.k].q.b.r = v', input: '{"k":"p"}' })), '[[[true],{"v":3}]]');
});

test('a segment above a ref-head subtree, evaluated by a call', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: refHeadModules, query: 'data.test[data.test.f("p")].q.b.r = v' })), '[[[true],{"v":3}]]');
});

test('a variable above a ref-head subtree ranges without raising its sibling conflict', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: refHeadModules, query: 'data.test[k].q.b.r = v' })), '[[[true],{"k":"p","v":3}]]');
});

test('a variable at the root above a ref-head subtree', () => {
  assert.equal(JSON.stringify(rowsOf({ modules: refHeadModules, query: 'data[k].p.q.b.r = v' })), '[[[true],{"k":"test","v":3}]]');
});

test('the conflicting branch itself still raises, through a variable above it', () => {
  assert.equal(failureOf({ modules: refHeadModules, query: 'data.test[k].q.a.r = v' }), 'eval_conflict_error: object keys must be unique');
});

test('the whole ref-head subtree still raises, through a variable above it', () => {
  assert.equal(failureOf({ modules: refHeadModules, query: 'data.test[k].q = v' }), 'eval_conflict_error: object keys must be unique');
});

test('a segment at the ref-head node, evaluated to the conflicting key, raises', () => {
  assert.equal(failureOf({ modules: refHeadModules, query: 'data.test.p.q[input.k].r = v', input: '{"k":"a"}' }), 'eval_conflict_error: object keys must be unique');
});

test('a variable at the ref-head node still raises the conflict it ranges over', () => {
  assert.equal(failureOf({ modules: refHeadModules, query: 'data.test.p.q[k].r = 3' }), 'eval_conflict_error: object keys must be unique');
});

test('a mixed object and ref set, reached through a segment above it', () => {
  const modules = ['package test\np.q[x].r := 1 if { x = "a" }\np.q[x].r := 2 if { x = "a" }\np.q[k] := 9 if { k = "s" }\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test[input.k].q.s = v', input: '{"k":"p"}' })), '[[[true],{"v":9}]]');
});

test('a number key is found by its written form alone', () => {
  const modules = ['package test\np[1] := true\n'];
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test = x' })), '[[[true],{"x":{"p":{"1":true}}}]]');
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p[1] = x' })), '[[[true],{"x":true}]]');
  assert.equal(JSON.stringify(rowsOf({ modules, query: 'data.test.p[1.0] = x' })), '[]');
});
