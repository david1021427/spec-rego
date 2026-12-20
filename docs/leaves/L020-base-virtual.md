# L020-base-virtual: Virtual over base documents

Where the base document and the rules share a path, the document there is the two
merged: objects merge key by key at every depth, the virtual value standing where both
give one, the base value showing where the rules give none — an undefined rule leaves
the base document under it visible, and an empty extent erases nothing. A virtual value
that is no object replaces the base outright. A ground segment reads the merged
document by value first and the base document as OPA's store reads it where the merged
keys miss (a number segment finds the object key of its text); a variable segment
ranges over the merged keys. The walk stands in front of the virtual-documents walk
(L019-virtual-docs), whose merge is one level deep; rule values and extents are that
leaf's.

Where a rule's path already holds a base value, or sits under a non-object one, the
program is refused at compile time (`conflicting rule for data path ... found`),
whatever the rule's kind or body; the merge is for base data beside or below that
path. A virtual object stands where the base holds an array, and a ref-head partial
object merges with the base data beside it.
