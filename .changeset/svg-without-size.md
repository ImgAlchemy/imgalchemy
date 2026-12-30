---
'@imgalchemy/core': patch
---

SVG files that don't give both their width and their height are no longer converted to an empty
picture in Chrome. Those with only a `viewBox` are drawn with a longer side of 1024 pixels, in every
browser.
