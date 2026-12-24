# Security policy

ImgAlchemy opens files that can come from anyone, on the device of the person who converts them.

## Supported versions

Only the latest release receives security fixes.

## Reporting a vulnerability

Please do **not** open a public issue. Report it privately through GitHub:
[Report a vulnerability](https://github.com/ImgAlchemy/imgalchemy/security/advisories/new),
or by e-mail to [contact@imgalchemy.com](mailto:contact@imgalchemy.com).

Include what you found, how to reproduce it, and the impact you expect. If a file triggers the
problem, attach it to the report. You get an answer within 3 working days, and credit in the
advisory if you wish.

## Scope

Particularly welcome:

- a crafted image that runs code, or reads memory it should not, through a decoder;
- a small file that exhausts the memory of the page despite the limits;
- metadata, such as a position, that stays in a file converted without it;
- a request sent anywhere but to the address of the library's own files.

Out of scope: reports produced only by automated scanners, and problems of the application that uses
the library.
