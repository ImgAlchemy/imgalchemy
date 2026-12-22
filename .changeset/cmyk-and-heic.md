---
'@imgalchemy/core': patch
'@imgalchemy/heic': patch
---

JPEG files made for printing (CMYK) get the colors of their profile in every browser and in Node.js,
where they could not be read before. HEIC photos look the same in Safari as elsewhere (Safari drew in
the HDR gain map of recent iPhones), and those whose turn is only in their EXIF come out upright.
