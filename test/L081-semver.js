// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's (Masterminds/semver strict).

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

test('is_valid accepts strict versions', () => {
  for (const v of ['1.0.0', '0.0.0', '10.20.30', 'v1.2.3', '1.2.3-0', '1.2.3-0a', '1.2.3-alpha.1',
    '1.2.3-x-y-z.-', '1.2.3+01', '1.2.3-rc.1+build.5', '18446744073709551615.0.0']) {
    is(`semver.is_valid(${JSON.stringify(v)})`, 'true');
  }
});

test('is_valid refuses everything else, non-strings included', () => {
  for (const v of ['', '1', '1.2', '1.2.3.4', '01.2.3', '1.02.3', '1.2.03', '1.2.3-01', '1.2.3-alpha.01',
    '1.2.3-', '1.2.3+', '1.2.3-alpha..1', '1.2.3-alpha_1', 'V1.2.3', ' 1.2.3', '1.2.3 ', '=1.2.3',
    '18446744073709551616.0.0', '1.2.3-ä']) {
    is(`semver.is_valid(${JSON.stringify(v)})`, 'false');
  }
  is('semver.is_valid(input)', 'false', '1');
  is('semver.is_valid(input)', 'false', 'null');
  is('semver.is_valid(input)', 'false', '["1.2.3"]');
});

test('compare orders by major, minor, patch', () => {
  is('semver.compare("1.0.0", "2.0.0")', '-1');
  is('semver.compare("2.0.0", "1.0.0")', '1');
  is('semver.compare("1.0.0", "1.0.0")', '0');
  is('semver.compare("1.2.3", "1.10.0")', '-1');
  is('semver.compare("v1.2.3", "1.2.3")', '0');
  is('semver.compare("1.2.3+01", "1.2.3+2")', '0');
  is('semver.compare("1.2.3", "1.2.3+build")', '0');
});

test('compare orders prereleases by the SemVer rules', () => {
  const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2',
    '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
  for (let i = 0; i + 1 < chain.length; i += 1) {
    is(`semver.compare("${chain[i]}", "${chain[i + 1]}")`, '-1');
    is(`semver.compare("${chain[i + 1]}", "${chain[i]}")`, '1');
  }
  is('semver.compare("1.2.3-0", "1.2.3-1")', '-1');
  is('semver.compare("1.2.3-1", "1.2.3-alpha")', '-1');
  is('semver.compare("1.2.3-alpha", "1.2.3-alpha")', '0');
  is('semver.compare("1.2.3-99999999999999999999999", "1.2.3-2")', '1');
});

test('compare refuses an invalid version in OPA\'s words', () => {
  fails('semver.compare("1", "1.0.0")', 'eval_builtin_error',
    'semver.compare: operand 1: string "1" is not a valid SemVer');
  fails('semver.compare("1.0.0", "1")', 'eval_builtin_error',
    'semver.compare: operand 2: string "1" is not a valid SemVer');
  fails('semver.compare("1.02.3", "1.2.3")', 'eval_builtin_error',
    'semver.compare: operand 1: string "1.02.3" is not a valid SemVer');
  fails('semver.compare("1.2.3", "1.2.3-01")', 'eval_builtin_error',
    'semver.compare: operand 2: string "1.2.3-01" is not a valid SemVer');
  fails('semver.compare(input, "1.2.3")', 'eval_type_error',
    'semver.compare: operand 1 must be string but got number', '1');
  fails('semver.compare("1.2.3", input)', 'eval_type_error',
    'semver.compare: operand 2 must be string but got boolean', 'true');
});
