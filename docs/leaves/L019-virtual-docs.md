# L019-virtual-docs: Virtual documents

A ref that stops above rules answers with the document the rules make there: a node
holding rules gives its rule set's value, a node holding none gives its extent, the
object of every child's document, undefined children left out and a function never a
document. A variable segment ranges over the keys of the document at its node, the
extent and the base document together, so `data[x]`, `data.test[x]` over a nested
package, and a variable followed by ground segments all bind what the tree holds; any
other segment is evaluated and the child it names, by the key as written, is walked
into (dynamic dispatch). An object rule set is asked at one ground key alone, so a
conflict on another key raises nothing there. The walk stands in front of the
evaluation core's by intercept; a ref whose ground prefix reaches a `ref`-kind rule set
is left to that leaf's prefix-filtered walk (L018-ref-heads). The merge with the base
document is one level deep here; L020-base-virtual deepens it.

A ref-head subtree is answered for the branch the ref asks about, however the
segments above it were written: a segment that evaluates to a ground key, and a
variable segment with segments still to walk, both reach the subtree through the
prefix-filtered walk, so a conflict on a sibling branch raises nothing there. The
conflicting branch itself, and the subtree whole, still raise it.
