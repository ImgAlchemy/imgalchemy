import { convert, isFormatId, isImgAlchemyError, outputName } from 'imgalchemy';

const files = document.querySelector<HTMLInputElement>('#files')!;
const to = document.querySelector<HTMLSelectElement>('#to')!;
const results = document.querySelector<HTMLUListElement>('#results')!;

async function add(file: File): Promise<void> {
  const item = results.appendChild(document.createElement('li'));
  item.textContent = `${file.name}: converting…`;
  if (!isFormatId(to.value)) return;
  try {
    const { blob, format, width, height } = await convert(file, to.value, {
      resize: { width: 1200 },
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = outputName(file.name, format);
    link.textContent = link.download;
    item.replaceChildren(link, ` ${width}×${height}, ${blob.size} bytes`);
  } catch (error) {
    item.textContent = `${file.name}: ${isImgAlchemyError(error) ? error.code : String(error)}`;
  }
}

files.addEventListener('change', () => {
  results.replaceChildren();
  for (const file of files.files ?? []) void add(file);
});
