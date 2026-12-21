# @imgalchemy/pdf

Reads the pages of PDF files, for
[`@imgalchemy/core`](https://github.com/ImgAlchemy/imgalchemy#readme). The `imgalchemy` package
already has it.

```bash
npm install @imgalchemy/core @imgalchemy/pdf
```

```ts
import { createConverter } from '@imgalchemy/core';
import { pdf } from '@imgalchemy/pdf';

const converter = createConverter({ plugins: [pdf({ dpi: 200 })] });
const { blob, info } = await converter.convert(file, 'png', { page: 2 });
info.pages; // number of pages in the file
```

Pages are drawn on the device by PDFium, through [PDF Bastion](https://www.npmjs.com/package/@pdfbastion/core),
which is downloaded with the first PDF. `dpi` is 144 by default.

Writing PDF files doesn't need this plugin: `@imgalchemy/core` does it.

## License

MIT
