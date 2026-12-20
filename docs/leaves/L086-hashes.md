# L086-hashes

`crypto.md5`, `crypto.sha1`, `crypto.sha256`.

OPA's three hash the string's UTF-8 bytes with Go's `crypto/md5`, `crypto/sha1` and `crypto/sha256` and
write the digest in lowercase hex. They are written here from their specifications (RFC 1321, FIPS 180-4)
in plain JavaScript over 32-bit words: JavaScript's bitwise operators already work in 32 bits, and
additions are cut back with `>>> 0`. MD5 pads little-endian with the 64-bit bit length; SHA-1 and SHA-256
pad big-endian.

The module exports `digest(algorithm, bytes)`, the shared core the HMAC leaf builds on. A non-string
operand is the catalogue's type error.
