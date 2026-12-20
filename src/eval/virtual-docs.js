// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in
// refs over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// A ref into `data` is walked over the rule tree beside the base document. A node holding rules answers with
// its rule set's value (an object rule set at one ground key alone, so a conflict on another key raises
// nothing there, as OPA does); a node holding none answers with its extent, the object of every child's
// document, children whose document is undefined left out and a function never a document at all. A segment
// that is an unbound variable ranges over the keys of the document at its node, extent and base together, so
// `data[x]` and `data.test[x]` bind the packages and rules the tree holds, nested ones included; a segment
// of any other term is evaluated and the child it names, by the key as written, is walked into.
//
// The walk stands in front of the evaluation core's (core/eval.js intercept), whose reduced walk iterates
// the base document alone wherever a package nests. A ref whose ground prefix reaches a `ref`-kind rule set
// is left to that leaf's own walk (L018-ref-heads), which filters by the prefix; everything else is walked
// here, rule values through the context's cache, object rule sets through their evaluator's `value` and
// `lookup`, so their conflicts are OPA's.

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook } from '../core/registry.js';
import { askRule, entriesOf } from '../core/rule-values.js';
import { compare, equal, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { ruleSetValue } from './eval/rules.js';

const patchedCaches = new WeakSet();
const extentMemos = new WeakMap();

// The context's cache, taught to answer an object rule set through its evaluator (whose whole value merges
// the documents under it and raises its key conflicts), as the cache already answers complete and set sets.
function ensureDocCache(ctx) {
  const { cache } = ctx;
  if (patchedCaches.has(cache)) return;
  patchedCaches.add(cache);
  const has = cache.has.bind(cache);
  cache.has = (rs) => {
    if (rs !== null && typeof rs === 'object' && rs.kind === 'object' && rs.kinds?.has('ref') !== true
      && cache.get(rs) === undefined) {
      cache.set(rs, askRule('object', 'value', rs, ctx));
      return true;
    }
    return has(rs);
  };
}

/** The document a rule-tree node contributes: its rule set's value, or the extent of its children. */
export function documentOf(node, ctx) {
  ensureDocCache(ctx);
  if (node.rules === null) return extentOf(node, ctx);
  const rs = node.rules;
  if (rs.kind === 'function') return undefined;
  if (rs.kind === 'ref' && !ctx.cache.has(rs)) {
    const value = askRule('ref', 'value', rs, ctx);
    ctx.cache.set(rs, value);
    return value;
  }
  return ruleSetValue(rs, ctx);
}

/** The extent of a tree node: an object of every child's document, undefined ones left out. */
export function extentOf(node, ctx) {
  let memo = extentMemos.get(ctx);
  if (memo === undefined) {
    memo = new Map();
    extentMemos.set(ctx, memo);
  }
  if (memo.has(node)) return memo.get(node);
  const pairs = [];
  const children = [...node.children.values()].sort((a, b) => compare(a.key, b.key));
  for (const child of children) {
    const value = documentOf(child, ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  const doc = objectOf(pairs);
  memo.set(node, doc);
  return doc;
}

defineHook('extent', extentOf);

// The extent `ext` laid over the base document `base` one level deep: the merge the base-virtual leaf
// deepens (L020-base-virtual). An empty extent leaves the base standing.
function mergeShallow(base, ext) {
  if (isObject(base) && isObject(ext)) {
    if (ext.size === 0) return base;
    const byKey = new Map(base.entries().map(([k, v]) => [keyOf(k), [k, v]]));
    for (const [k, v] of ext.entries()) {
      const prior = byKey.get(keyOf(k));
      const kept = prior !== undefined && isObject(prior[1]) && isObject(v) && v.size === 0 ? prior[1] : v;
      byKey.set(keyOf(k), [k, kept]);
    }
    return objectOf([...byKey.values()]);
  }
  if (isObject(ext) && ext.size === 0) return base;
  return ext;
}

const mergedDoc = (node, base, ctx) => (base === undefined ? extentOf(node, ctx) : mergeShallow(base, extentOf(node, ctx)));

const isUnbound = (seg, env) => seg.kind === 'Var' && !env.isBound(seg.name);

// The walk under a merge of the base-virtual leaf's (`merge` given): a merged document is stepped into by
// value first and by the store's reading where the value's own keys miss, so a number segment still finds
// the base object's key of its text below a merged object.
function* walkMerged(doc, base, path, idx, env) {
  if (idx === path.length) {
    if (doc !== undefined) yield [doc, env];
    return;
  }
  const seg = path[idx];
  if (isUnbound(seg, env)) {
    for (const [k, v] of entriesOf(doc)) {
      yield* walkMerged(v, baseStep(base, k), path, idx + 1, env.bind(seg.name, k));
    }
    return;
  }
  for (const [k, e] of evaluate(seg, env)) {
    const next = doc === undefined ? undefined : valueStep(doc, k);
    const nextBase = baseStep(base, k);
    if (next !== undefined) yield* walkMerged(next, nextBase, path, idx + 1, e);
    else if (isObject(doc) && nextBase !== undefined) yield* walkWithStep(nextBase, path, idx + 1, e, baseStep);
  }
}

function* walkObjectGround(node, base, path, idx, env, merge) {
  for (const [k, e] of evaluate(path[idx], env)) {
    const hit = askRule('object', 'lookup', node.rules, k, e.ctx);
    const child = node.children.get(writtenKey(k));
    const baseChild = base === undefined ? undefined : baseStep(base, k);
    if (hit !== undefined) {
      if (child !== undefined) {
        const childDoc = documentOf(child, e.ctx);
        if (childDoc !== undefined && !equal(hit, childDoc)) {
          throw regoError(CODES.evalConflict, 'object keys must be unique');
        }
      }
      if (merge === null) yield* walkWithStep(hit, path, idx + 1, e, valueStep);
      else yield* walkMerged(merge(baseChild, hit), baseChild, path, idx + 1, e);
    } else {
      yield* walkData(path, idx + 1, child, baseChild, e, merge);
    }
  }
}

const isRefKind = (rs) => rs.kind === 'ref' || rs.kinds?.has('ref') === true;

// The ref from the root to `node`, then the ground `key`, then the segments `rest`: re-evaluating it lets
// the ref-head walk answer with its prefix filter, so a conflict on a sibling branch of a ref-kind subtree
// raises nothing for the branch this ref asks about (as OPA's partial evaluation answers it).
function syntheticRef(node, key, rest) {
  const scalar = (value) => ({ kind: 'Scalar', value, text: '' });
  return {
    kind: 'Ref',
    head: { kind: 'Var', name: 'data', text: 'data' },
    path: [...node.path.map(scalar), scalar(key), ...rest],
    text: '',
  };
}

function* walkRuleNode(node, base, path, idx, env, merge) {
  const rs = node.rules;
  if (rs.kind === 'function') return;
  if (isRefKind(rs) && idx < path.length && !isUnbound(path[idx], env)) {
    for (const [k, e] of evaluate(path[idx], env)) {
      yield* evaluate(syntheticRef(node, k, path.slice(idx + 1)), e);
    }
    return;
  }
  if (rs.kind === 'object') {
    if (idx === path.length || isUnbound(path[idx], env)) {
      if (merge !== null) {
        yield* walkMerged(merge(base, documentOf(node, env.ctx)), base, path, idx, env);
        return;
      }
      if (idx === path.length) {
        const value = documentOf(node, env.ctx);
        if (value !== undefined) yield [value, env];
        return;
      }
      const whole = documentOf(node, env.ctx);
      const doc = base === undefined ? whole : mergeShallow(base, whole);
      yield* walkWithStep(doc, path, idx, env, valueStep);
      return;
    }
    yield* walkObjectGround(node, base, path, idx, env, merge);
    return;
  }
  const value = documentOf(node, env.ctx);
  if (value === undefined) {
    if (merge !== null) yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (merge === null) yield* walkWithStep(value, path, idx, env, valueStep);
  else yield* walkMerged(merge(base, value), base, path, idx, env);
}

/** The walk of a `data` ref over the rule tree beside the base document; `merge` is the base-virtual
 * leaf's merge of a base and a virtual document, or null for this leaf's one-level merge. */
export function* walkData(path, idx, node, base, env, merge = null) {
  if (node === undefined) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (node.rules !== null) {
    yield* walkRuleNode(node, base, path, idx, env, merge);
    return;
  }
  if (idx + 1 < path.length && isUnbound(path[idx], env)) {
    // A variable segment with segments still to walk: the keys are the children's and the base's, but no
    // child's whole document is demanded yet, so each key is walked by its own ref instead of through the
    // extent — a ref-kind child's sibling conflict then raises nothing for the branch asked about.
    const byKey = new Map();
    for (const child of node.children.values()) byKey.set(keyOf(child.key), child.key);
    for (const [k] of entriesOf(base)) if (!byKey.has(keyOf(k))) byKey.set(keyOf(k), k);
    const keys = [...byKey.values()].sort(compare);
    for (const k of keys) {
      yield* evaluate(syntheticRef(node, k, path.slice(idx + 1)), env.bind(path[idx].name, k));
    }
    return;
  }
  if (idx === path.length || isUnbound(path[idx], env)) {
    if (merge !== null) {
      yield* walkMerged(merge(base, extentOf(node, env.ctx)), base, path, idx, env);
      return;
    }
    const doc = mergedDoc(node, base, env.ctx);
    if (doc === undefined) return;
    if (idx === path.length) yield [doc, env];
    else yield* walkWithStep(doc, path, idx, env, valueStep);
    return;
  }
  for (const [k, e] of evaluate(path[idx], env)) {
    const child = node.children.get(writtenKey(k));
    const baseChild = base === undefined ? undefined : baseStep(base, k);
    yield* walkData(path, idx + 1, child, baseChild, e, merge);
  }
}

// Whether the ground prefix of `path` reaches a `ref`-kind rule set, whose own walk filters by the prefix.
export function reachesRef(path, root, env) {
  let node = root;
  for (let i = 0; i < path.length; i += 1) {
    if (node === undefined) return false;
    if (node.rules !== null && isRefKind(node.rules)) return true;
    if (node.rules !== null) return false;
    const seg = path[i];
    let key;
    if (seg.kind === 'Scalar') key = seg.value;
    else if (seg.kind === 'Var' && env.isBound(seg.name)) key = env.lookup(seg.name);
    else return false;
    node = node.children.get(writtenKey(key));
  }
  return node !== undefined && node.rules !== null && isRefKind(node.rules);
}

/** The walk of a `data` ref under `merge`, or null when this walk does not answer the ref. */
export function walkRef(ref, env, merge = null) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return null;
  const tree = env.ctx.program.tree;
  if (tree === null || tree === undefined) return null;
  if (reachesRef(ref.path, tree, env)) return null;
  return walkData(ref.path, 0, tree, env.ctx.data, env, merge);
}

intercept('node', 'Ref', (ref, env, next) => walkRef(ref, env) ?? next());
