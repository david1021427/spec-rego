// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged
// (DESIGN.md "Rules and documents").
//
// Where the base document and the rules share a path, the document at that path is the two merged: objects
// merge key by key, at every depth, the virtual value standing where both give one and the base value
// showing where the rules give none — a rule that is undefined leaves the base document under it visible,
// and an empty extent erases nothing. A virtual value that is no object replaces the base outright.
//
// The walk is the virtual-documents leaf's (L019-virtual-docs), whose merge is one level deep; this leaf
// stands in front of it with the deep merge, so a ref into `data` is answered with the merged document at
// every depth, and a ground segment still reads the base document as OPA's store reads it below one.

import { intercept } from '../core/eval.js';
import { defineHook } from '../core/registry.js';
import { isObject, objectOf } from '../core/value.js';
import { extentOf, walkRef } from './virtual-docs.js';

/** The base document `base` with the virtual document `ext` merged over it, at every depth. */
export function mergeDeep(base, ext) {
  if (ext === undefined) return base;
  if (!isObject(ext)) return ext;
  if (!isObject(base)) return ext.size === 0 && base !== undefined ? base : ext;
  const pairs = ext.entries().map(([k, v]) => {
    const under = base.get(k);
    return [k, under === undefined ? v : mergeDeep(under, v)];
  });
  for (const [k, v] of base.entries()) if (ext.get(k) === undefined) pairs.push([k, v]);
  return objectOf(pairs);
}

defineHook('merge', (base, node, ctx) => mergeDeep(base, extentOf(node, ctx)));

intercept('node', 'Ref', (ref, env, next) => walkRef(ref, env, mergeDeep) ?? next());
