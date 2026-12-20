// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA's two are Masterminds/semver's StrictNewVersion and Version.Compare. Strict parsing is the SemVer 2.0.0
// grammar whole: an optional lowercase "v", then MAJOR.MINOR.PATCH as decimal numbers without leading zeros (a
// lone 0 stands), each fitting a uint64; an optional prerelease of dot-separated identifiers, each either a
// number without leading zeros or alphanumeric with a letter or hyphen; optional build metadata of dot-separated
// [0-9A-Za-z-] identifiers, leading zeros allowed. Anything else — "1", "1.2", "01.2.3", "1.2.3-01", "1.2.3-",
// "1.2.3+", surrounding space — is not a version. A major, minor or patch past 2^64-1 is not one either:
// Masterminds reads them with ParseUint and refuses the overflow.
//
// Compare orders by major, minor, patch, then by prerelease: a version with a prerelease precedes the same
// version without one; prerelease identifiers compare one by one, numeric identifiers (digits only, fitting a
// uint64 — ParseUint's reading, so an identifier past uint64 counts as alphanumeric) numerically and before
// alphanumeric ones, alphanumeric ones bytewise; when every shared identifier is equal, the longer prerelease
// follows the shorter. Build metadata takes no part.
//
// semver.is_valid answers false for a non-string as for an invalid string. semver.compare's operands are
// strings (the catalogue's type error otherwise), and an invalid one is OPA's eval_builtin_error
// `semver.compare: operand N: string "..." is not a valid SemVer`, the string Go-quoted.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const STRICT = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const UINT64_MAX = 18446744073709551615n;

/** The parsed strict version of `s` ({major, minor, patch, prerelease}), or null when `s` is not one. */
function parse(s) {
  const m = STRICT.exec(s);
  if (m === null) return null;
  const parts = [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])];
  if (parts.some((p) => p > UINT64_MAX)) return null;
  return { major: parts[0], minor: parts[1], patch: parts[2], prerelease: m[4] ?? '' };
}

/** One prerelease identifier's numeric value, or null when Masterminds' ParseUint would refuse it. */
function numericOf(part) {
  if (!/^\d+$/.test(part)) return null;
  const n = BigInt(part);
  return n > UINT64_MAX ? null : n;
}

/** Two prerelease identifiers in Masterminds' order: numeric before alphanumeric, each kind in its own order. */
function comparePart(a, b) {
  const na = numericOf(a);
  const nb = numericOf(b);
  if (na !== null && nb !== null) return na < nb ? -1 : na > nb ? 1 : 0;
  if (na !== null) return -1;
  if (nb !== null) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Two prereleases in Masterminds' order: identifier by identifier, then the longer after the shorter. */
function comparePrereleases(a, b) {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  const as = a.split('.');
  const bs = b.split('.');
  const shared = Math.min(as.length, bs.length);
  for (let i = 0; i < shared; i += 1) {
    const cmp = comparePart(as[i], bs[i]);
    if (cmp !== 0) return cmp;
  }
  return as.length < bs.length ? -1 : as.length > bs.length ? 1 : 0;
}

/** Two parsed versions in Masterminds' order. */
function compareVersions(a, b) {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return comparePrereleases(a.prerelease, b.prerelease);
}

function isValid([value]) {
  return typeof value === 'string' && parse(value) !== null;
}

function compare(args) {
  const parsed = [1, 2].map((pos) => {
    const s = operandOf('semver.compare', pos, args[pos - 1], 'string');
    const version = parse(s);
    if (version === null) {
      throw builtinError('semver.compare', `operand ${pos}: string ${quote(s)} is not a valid SemVer`);
    }
    return version;
  });
  return num(BigInt(compareVersions(parsed[0], parsed[1])));
}

defineBuiltin('semver.is_valid', { fn: isValid });
defineBuiltin('semver.compare', { fn: compare });
