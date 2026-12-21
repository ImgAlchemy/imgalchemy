'use client';

import { convert, isFormatId, isImgAlchemyError, outputName } from 'imgalchemy';
import { useState } from 'react';

interface Result {
  name: string;
  text: string;
  url?: string;
}

async function run(file: File, to: string): Promise<Result> {
  if (!isFormatId(to)) return { name: file.name, text: `Unknown format: ${to}` };
  try {
    const { blob, format, width, height } = await convert(file, to, { resize: { width: 1200 } });
    return {
      name: outputName(file.name, format),
      text: `${width}×${height}, ${blob.size} bytes`,
      url: URL.createObjectURL(blob),
    };
  } catch (error) {
    return { name: file.name, text: isImgAlchemyError(error) ? error.code : String(error) };
  }
}

/** A client component: images are converted in the browser, never on the server. */
export function Converter() {
  const [to, setTo] = useState('webp');
  const [results, setResults] = useState<Result[]>([]);

  return (
    <>
      <p>
        <label>
          Images{' '}
          <input
            id="files"
            type="file"
            multiple
            onChange={(event) => {
              for (const { url } of results) if (url) URL.revokeObjectURL(url);
              setResults([]);
              for (const file of event.currentTarget.files ?? []) {
                void run(file, to).then((result) => setResults((all) => [...all, result]));
              }
            }}
          />
        </label>{' '}
        <label>
          to{' '}
          <select id="to" value={to} onChange={(event) => setTo(event.currentTarget.value)}>
            {['webp', 'avif', 'jpg', 'png'].map((format) => (
              <option key={format}>{format}</option>
            ))}
          </select>
        </label>
      </p>
      <ul id="results">
        {results.map(({ name, text, url }, index) => (
          <li key={url ?? index}>
            {url ? (
              <a href={url} download={name}>
                {name}
              </a>
            ) : (
              name
            )}{' '}
            {text}
          </li>
        ))}
      </ul>
    </>
  );
}
