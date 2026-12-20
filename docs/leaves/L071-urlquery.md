# L071-urlquery

`urlquery.encode`, `urlquery.decode`, `urlquery.encode_object`, `urlquery.decode_object`.

OPA's four are Go's `url.QueryEscape`, `url.QueryUnescape`, `url.Values.Encode` and `url.ParseQuery` over
the string's UTF-8 bytes. `QueryEscape` keeps the unreserved bytes (letters, digits, `-`, `_`, `.`, `~`),
writes a space as `+`, and percent-escapes every other byte with uppercase hex — including `$&+,/:;=?@`.
`QueryUnescape` reads `+` back as a space and `%XX` (either hex case) as its byte; a `%` without two hex
digits behind it is Go's `EscapeError`, `invalid URL escape "%zz"`, the escape Go-quoted. The unescaped
bytes become a string as Go's JSON output reads them: valid UTF-8 kept, every other byte one U+FFFD.

`urlquery.encode_object` builds `url.Values` from the object: keys sorted bytewise, each key's values in
the order the object gives them (an array's own order, a set's sorted order), every key and value
QueryEscaped, joined `k=v` with `&`; an empty array or set contributes nothing. A key that is not a string,
an array or set element that is not a string, and a value that is none of string, array or set are refused
in OPA's words: `object keys must be strings`, `array elements must be strings`, `set elements must be
strings`, `object values must be strings, arrays, or sets`.

`urlquery.decode_object` is `url.ParseQuery`: parts split on `&`, a part holding `;` refuses the whole
query with `invalid semicolon separator in query` (and that refusal stands over an escape error, as Go's
does), empty parts are skipped, a part splits at its first `=` (no `=` means an empty value), key and value
are QueryUnescaped, and repeated keys gather their values in order. The first escape error refuses the
query when no semicolon does.
