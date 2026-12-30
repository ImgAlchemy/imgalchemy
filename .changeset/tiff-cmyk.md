---
'@imgalchemy/core': patch
---

TIFF files in CMYK are read in every browser and in Node.js, where only Safari could, and their
colors go through their own profile, as for JPEG files. Those compressed as JPEG
inside are still read by Safari only.
