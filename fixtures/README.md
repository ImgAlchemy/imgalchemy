# Test fixtures

All generated for this project, without any third-party image, from the same 64×48 gradient: red
grows from left to right, green from top to bottom.

| File                                        | Content                                                  |
| ------------------------------------------- | -------------------------------------------------------- |
| `sunset.{jpg,bmp,ico,pdf,psd,heic,jxl,tif}` | The gradient                                             |
| `sunset-lzw.tif`                            | The same, with LZW compression                           |
| `two-pages.tif`                             | 2 pages                                                  |
| `photo-gps.{jpg,heic}`                      | With made-up EXIF and XMP: date, camera, place (Lisbon)  |
| `animated.gif`                              | 2 frames of 32×24                                        |
| `raw-files.ts`                              | Builds small RAW files around a JPEG preview             |
| `cmyk.jpg`, `cmyk-v4.jpg`                   | Inks in CMYK, with made-up printer profiles (ICC v2, v4) |
| `cmyk.tif`                                  | The same inks and the v2 profile, in LZW                 |
| `cmyk-no-profile.jpg`                       | The same inks, without a profile                         |

PNG, WebP, AVIF and SVG inputs are made by the tests themselves.

The CMYK files and their profiles come from `make/cmyk.py` (Python and Pillow): the profiles are
built from a simple model of inks on paper, which the tests compute again to check the colors.
