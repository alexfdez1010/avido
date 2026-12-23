import type * as PdfJs from 'pdfjs-dist';
import { version } from 'pdfjs-dist/package.json';

/** Copied by scripts/build-pwa.cjs. The version in the path lets browsers cache it for good. */
const BASE = `/pdfjs/${version}`;

let loading: Promise<typeof PdfJs> | null = null;

/** Loads PDF.js the first time a PDF is opened. It is a module of its own, outside the app bundle. */
function engine(): Promise<typeof PdfJs> {
  loading ??= new Promise<typeof PdfJs>((resolve, reject) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = `${BASE}/loader.mjs`;
    script.onload = () => resolve((globalThis as unknown as { avidoPdf: typeof PdfJs }).avidoPdf);
    script.onerror = () => reject(new Error('PDF.js could not be loaded'));
    document.head.append(script);
  }).then((pdf) => {
    pdf.GlobalWorkerOptions.workerSrc = `${BASE}/pdf.worker.min.mjs`;
    return pdf;
  }).catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

export async function openPdf(data: Uint8Array): Promise<PdfJs.PDFDocumentLoadingTask> {
  const pdf = await engine();
  return pdf.getDocument({
    data,
    cMapUrl: `${BASE}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${BASE}/standard_fonts/`,
    // WebAssembly would need a looser content policy. The scripts in this folder do the same job.
    useWasm: false,
    wasmUrl: `${BASE}/wasm/`,
  });
}
