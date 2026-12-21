---
'@imgalchemy/core': patch
'@imgalchemy/pdf': patch
---

An image with a side too long for its output format (16383 pixels for WebP) is refused with
`TOO_MANY_PIXELS` and an explanation, instead of `INTERNAL`.
