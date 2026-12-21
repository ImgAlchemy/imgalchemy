import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { convert, isFormatId, isImgAlchemyError, outputName } from 'imgalchemy';

const [to, ...files] = process.argv.slice(2);
if (!isFormatId(to) || files.length === 0) {
  console.error('Usage: node index.js <format> <image>…');
  process.exit(1);
}

await mkdir('out', { recursive: true });
await Promise.all(
  files.map(async (path) => {
    try {
      const { blob, width, height } = await convert(await readFile(path), to, {
        resize: { width: 1200 },
      });
      const output = join('out', outputName(basename(path), to));
      await writeFile(output, blob.stream());
      console.log(`${output} ${width}×${height}, ${blob.size} bytes`);
    } catch (error) {
      console.error(`${path}: ${isImgAlchemyError(error) ? error.code : error}`);
      process.exitCode = 1;
    }
  }),
);
