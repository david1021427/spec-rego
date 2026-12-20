# L022-some: `some x, y`

`some x, y` declares locals in the body it stands in. The declaration binds nothing: the
literal's env passes through, and the literals that follow bind the variables, by
unification, by a ref that ranges over them, or by `:=` patterns in nested bodies. The
parser reads one term and decides: an `in` after it, or after a second term, hands the
terms to the `some … in` entry (L024-some-in), patterns included; otherwise the terms
must be variables, comma-separated, and anything else is a parse error. A bare `input`
or `data` is read as the variable it names. Which name a declared variable has, where a
declaration may stand, and the errors of one nothing uses, one declared twice, or one
that comes after a reference are the compile stages' (L012-assign's `locals` stage and
L032-declarations), which read the `Some` node.

A call's operands are evaluated with the refs among them first, as OPA's compiler
rewrites them: a variable a ref iterates over is bound for the whole call, left of the
ref too. That holds for user function calls and the simple builtins as for catalogue
builtins, in a standalone literal and with an output argument alike.
