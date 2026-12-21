---
'imgalchemy': minor
'@imgalchemy/core': minor
'@imgalchemy/heic': minor
'@imgalchemy/pdf': minor
---

Works in Node.js too, in worker threads and without any native module: every format but SVG input.
`convert()` and `decode()` also take the bytes of a file, `encode()` and watermarks take pixels as
`{ data, width, height }`. Photos that the browser can't read by itself are now turned as their
file says.
