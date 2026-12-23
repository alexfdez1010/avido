import { tx } from '@/i18n';

import { showAlert } from './alert.web';
import { booksDirectory, File as StoredFile } from './file-system.web';
import { requestPersistence } from './ready.web';

const EXTENSIONS = ['.epub', '.pdf', '.txt', '.md', '.markdown'];

function chooseFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = [...EXTENSIONS, 'application/epub+zip', 'application/pdf', 'text/plain', 'text/markdown'].join(',');
    input.style.display = 'none';
    const finish = () => {
      input.remove();
      resolve(Array.from(input.files ?? []));
    };
    input.addEventListener('change', finish);
    input.addEventListener('cancel', finish);
    document.body.append(input);
    input.click();
  });
}

/** Where to keep a file: the same book again goes in the same place, another one gets a new name. */
function placeFor(name: string, size: number): StoredFile {
  const dot = name.lastIndexOf('.');
  for (let n = 1; ; n++) {
    const file = new StoredFile(booksDirectory(), n === 1 ? name : `${name.slice(0, dot)} (${n})${name.slice(dot)}`);
    if (!file.exists || file.size === size) return file;
  }
}

/** Copies the chosen books into the app. Resolves with how many were added. */
export async function pickBookFiles(): Promise<number> {
  const files = await chooseFiles();
  if (!files.length) return 0;
  void requestPersistence();
  const rejected: string[] = [];
  let full = false;
  let added = 0;
  for (const file of files) {
    if (!EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext)) || file.size === 0) {
      rejected.push(file.name);
      continue;
    }
    try {
      const place = placeFor(file.name, file.size);
      if (!place.exists) await place.save(new Uint8Array(await file.arrayBuffer()));
      added++;
    } catch (error) {
      full ||= error instanceof DOMException && error.name === 'QuotaExceededError';
      rejected.push(file.name);
    }
  }
  if (rejected.length) {
    showAlert(
      full ? tx('No queda espacio en este navegador', 'This browser is out of space') : tx('Algunos archivos no se han añadido', 'Some files were not added'),
      full ? rejected.join('\n') : `${tx('Se pueden leer EPUB, PDF, TXT y Markdown.', 'EPUB, PDF, TXT and Markdown can be read.')}\n${rejected.join('\n')}`
    );
  }
  return added;
}
