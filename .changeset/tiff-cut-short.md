---
'@imgalchemy/core': patch
---

A TIFF file cut short is refused with `CORRUPT_FILE`, where a missing page could come out black, or
not be counted, without an error. In Safari, asking for the second page of a file that only Safari
can read no longer gives the first one, and `info.pages` says how many there are.
