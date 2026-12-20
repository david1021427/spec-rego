// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "The parser" and "The AST").
//
// A `some` literal declares its variables in the body it stands in: the declaration itself binds nothing, so its
// evaluator answers the env it was given, and the binding is left to the literals that follow. Which name a
// declared variable has, where it may be declared, and the errors of a declaration nothing uses or one that
// comes too late are the compile stages' (the `locals` stage of L012-assign and the `declarations` stage of
// L032-declarations, which read the `Some` node this leaf builds).
//
// The parser reads one term, then decides: an `in` after it (or after a second term) makes the literal a
// `some … in`, handed to that entry (L024-some-in) with the terms already read, patterns included; otherwise
// the terms must be variables, a comma-separated list of them, and anything else is a parse error. A bare
// `input` or `data` is read as the variable it names, so the stages answer for it as they do for a `:=` target.

import { treeNodeAt } from '../compiler/modules.js';
import { catalogueEntry } from '../core/catalogue.js';
import { afterStages } from '../core/compile.js';
import { CODES, RegoError, compileErrors } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { bareNames, isReady, ready } from '../core/iteration.js';
import { SIMPLE_BUILTINS, emitResult, evalArgs } from '../eval/eval/builtins.js';
import { builtinOf, defineNode, defineSyntax, specialOf, syntaxOf } from '../core/registry.js';

// The variable a declaration term names: a Var, or the bare ref of a root document read as its variable.
function declaredVar(p, term) {
  if (term.kind === 'Var') return term;
  if (term.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var'
    && (term.head.name === 'input' || term.head.name === 'data')) return term.head;
  return p.fail('expected variable after "some"');
}

// The `some … in` entry, handed the key/value terms already read; the parser stands before the `in`.
function handOver(p, token, terms) {
  const someIn = syntaxOf('literal', 'some in');
  if (someIn === undefined) return p.fail('expected variable after "some"');
  return someIn(p, token, terms);
}

// The `some` entry of the literal table. `token` is the `some` token, already consumed.
function parseSome(p, token) {
  const first = p.parseTerm(11);
  if (p.at('in')) return handOver(p, token, [first]);
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    const second = p.parseTerm(11);
    if (p.at('in')) return handOver(p, token, [first, second]);
    p.reset(mark);
  }
  const vars = [declaredVar(p, first)];
  while (p.accept(',')) vars.push(declaredVar(p, p.parseTerm(11)));
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// A declaration holds as it stands: the env passes through, and later literals bind the variables.
function* evalSome(_literal, env) {
  yield env;
}

defineNode('Some', evalSome);

// A root document declared by `some`: in a module's rule it shadows the document, which OPA refuses as it
// refuses a `:=` of one; in the query it declares a local of that name, and every later bare mention of the
// name in its body is that variable (as the `locals` stage already writes a query's `input := 1`).
const ROOTS = new Set(['input', 'data']);

const isRootRef = (term) => term?.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var'
  && ROOTS.has(term.head.name);

// The first root document a `Some` under `node` declares, or null.
function shadowedRoot(node) {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = shadowedRoot(item);
      if (found !== null) return found;
    }
    return null;
  }
  if (node === null || typeof node !== 'object' || typeof node.kind !== 'string') return null;
  if (node.kind === 'Some') return node.vars.find((v) => ROOTS.has(v.name))?.name ?? null;
  for (const value of Object.values(node)) {
    const found = shadowedRoot(value);
    if (found !== null) return found;
  }
  return null;
}

// `node` with each bare mention of a declared root document read as the variable it is; the node in its place.
function readRoots(node, declared) {
  if (Array.isArray(node)) return node.map((item) => readRoots(item, declared));
  if (node === null || typeof node !== 'object' || typeof node.kind !== 'string') return node;
  if (isRootRef(node) && declared.has(node.head.name)) {
    return { kind: 'Var', name: node.head.name, text: node.text };
  }
  if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') {
    const inner = new Set(declared);
    readBody(node.body, inner);
    for (const field of ['term', 'key', 'value']) if (node[field]) node[field] = readRoots(node[field], inner);
    return node;
  }
  if (node.kind === 'Every') {
    node.domain = readRoots(node.domain, declared);
    readBody(node.body, new Set(declared));
    return node;
  }
  if (node.kind === 'And' || node.kind === 'Or') {
    readBody(node.left, new Set(declared));
    readBody(node.right, new Set(declared));
    return node;
  }
  for (const [field, value] of Object.entries(node)) {
    if (field === 'with') for (const modifier of value) modifier.value = readRoots(modifier.value, declared);
    else if (field !== 'fn') node[field] = readRoots(value, declared);
  }
  return node;
}

function readBody(body, declared) {
  for (const literal of body) {
    readRoots(literal, declared);
    if (literal.kind === 'Some') {
      for (const v of literal.vars) if (ROOTS.has(v.name)) declared.add(v.name);
    }
  }
}

afterStages((program) => {
  for (const module of program.modules) {
    const shadowed = shadowedRoot(module.rules);
    if (shadowed !== null) {
      throw compileErrors([{
        code: CODES.compile,
        message: `variables must not shadow ${shadowed} (use a different variable name)`,
      }]);
    }
  }
  readBody(program.query, new Set());
  // OPA's declaration rewrite takes `some` declarations out of the query body once they have done their
  // work, so a declaration is not one of the query's expressions and answers nothing at evaluation.
  program.query = program.query.filter((literal) => literal.kind !== 'Some');
});

// OPA evaluates a builtin's operands with the refs among them first: a variable a ref iterates over is
// bound for the whole call, left of the ref too (`foo == input.foos[foo]` binds foo from the ref, then
// compares). The core's argument walk runs left to right, so a call whose operands wait on such a ref is
// answered here: the refs run first (core/iteration.js `ready`, as composite terms already do), then the
// operands and the builtin under the env they bound.
function isBuiltinEvalError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

function* evalCallAfterRefs(call, entry, impl, env) {
  const hasOut = call.args.length === entry.arity + 1;
  const inputTerms = hasOut ? call.args.slice(0, entry.arity) : call.args;
  const outputTerm = hasOut ? call.args[entry.arity] : null;
  for (const e0 of ready(inputTerms, env, evaluate)) {
    for (const [vals, e] of evalArgs(inputTerms, e0)) {
      const bctx = { name: call.target.name, ctx: e.ctx };
      try {
        if (impl.fn !== undefined) {
          yield* emitResult(impl.fn(vals, bctx), outputTerm, e);
        } else {
          for (const res of impl.relation(vals, bctx)) yield* emitResult(res, outputTerm, e);
        }
      } catch (err) {
        if (isBuiltinEvalError(err)) {
          e.ctx.builtinErrors.push(err);
          if (e.ctx.strict) throw err;
        } else {
          throw err;
        }
      }
    }
  }
}

// A call whose operands wait on a ref among them, answered by the core under the env the refs bound: the
// re-dispatch re-enters this intercept with every waiting name bound, so it falls through to the core's own
// call. The depth guard only bounds a pathological re-entry; the refs bind what `ready` promised, so one
// level is the norm.
const redispatchDepths = new WeakMap();

function* callAfterRefs(call, inputTerms, env) {
  const depth = redispatchDepths.get(call) ?? 0;
  redispatchDepths.set(call, depth + 1);
  try {
    for (const e0 of ready(inputTerms, env, evaluate)) yield* evaluate(call, e0);
  } finally {
    redispatchDepths.set(call, depth);
  }
}

// The input terms of a call of `arity` inputs (an output term last, when present), or null when the call
// does not wait on a ref among them.
function waitingInputs(call, arity, env) {
  const hasOut = call.args.length === arity + 1;
  if (call.args.length !== arity && !hasOut) return null;
  const inputTerms = hasOut ? call.args.slice(0, arity) : call.args;
  const waiting = bareNames(inputTerms).some((n) => !env.isBound(n));
  return waiting && isReady(inputTerms, env) ? inputTerms : null;
}

const redispatchCapped = (call) => (redispatchDepths.get(call) ?? 0) >= 8;

// A user function call waiting on a ref among its arguments, answered after the refs; null when it does not.
function functionCallAfterRefs(call, env) {
  const tree = env.ctx.program.tree;
  const ruleSet = tree === null || tree === undefined ? undefined : treeNodeAt(tree, call.target.path)?.rules;
  if (!ruleSet) return null;
  const arity = ruleSet.rules[0]?.args?.length ?? ruleSet.default?.args?.length ?? 0;
  const inputTerms = waitingInputs(call, arity, env);
  return inputTerms === null || redispatchCapped(call) ? null : callAfterRefs(call, inputTerms, env);
}

intercept('node', 'Call', (call, env, next) => {
  const target = call.target;
  if (target?.kind === 'function') return functionCallAfterRefs(call, env) ?? next();
  if (target?.kind !== 'builtin') return next();
  const { name } = target;
  if (name === 'assign' || name === 'eq' || specialOf(name) !== undefined) return next();
  const entry = catalogueEntry(name);
  if (entry === undefined) return next();
  const inputTerms = waitingInputs(call, entry.arity, env);
  if (inputTerms === null) return next();
  const impl = builtinOf(name);
  if (impl !== undefined) return evalCallAfterRefs(call, entry, impl, env);
  if (!SIMPLE_BUILTINS.has(name) || redispatchCapped(call)) return next();
  return callAfterRefs(call, inputTerms, env);
});
