# L081-semver

`semver.is_valid`, `semver.compare`.

OPA's two are Masterminds/semver's `StrictNewVersion` and `Version.Compare`. A strict version is the SemVer
2.0.0 grammar whole: an optional lowercase `v`, then `MAJOR.MINOR.PATCH` as decimal numbers without leading
zeros (a lone `0` stands), each fitting a uint64 — Masterminds reads them with `ParseUint` and refuses the
overflow; an optional prerelease of dot-separated identifiers, each either a number without leading zeros or
alphanumeric with a letter or hyphen; optional build metadata of dot-separated `[0-9A-Za-z-]` identifiers,
leading zeros allowed. `1`, `1.2`, `01.2.3`, `1.2.3-01`, `1.2.3-`, `1.2.3+` and surrounding space are all
refused.

`semver.compare` orders by major, minor, patch, then prerelease: a prerelease precedes the release itself;
identifiers compare one by one, numeric ones (digits only, fitting a uint64 — an identifier past uint64
counts as alphanumeric, as `ParseUint` refuses it) numerically and before alphanumeric ones, alphanumeric
ones bytewise; when every shared identifier is equal, the longer prerelease follows the shorter. Build
metadata takes no part, so `1.2.3+01` and `1.2.3+2` compare equal.

`semver.is_valid` answers `false` for a non-string as for an invalid string. `semver.compare`'s operands are
strings (the catalogue's type error otherwise), and an invalid one is OPA's `eval_builtin_error`
`semver.compare: operand N: string "..." is not a valid SemVer`, the string Go-quoted.
