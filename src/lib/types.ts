export type BookFormat = 'epub' | 'pdf' | 'txt' | 'md';

export type BookLocation = { chapter: number; block: number };

export type Bookmark = {
  id: string;
  chapter: number;
  block: number;
  pdfPage?: number;
  progress: number;
  excerpt: string;
  createdAt: number;
};

export type Book = {
  id: string;
  uri: string;
  fileName: string;
  format: BookFormat;
  size: number;
  title: string;
  author?: string;
  coverUri?: string;
  /** The server looked inside the file and it has no cover. */
  noCover?: boolean;
  hue: number;
  addedAt: number;
  firstOpenedAt?: number;
  lastOpenedAt?: number;
  finishedAt?: number;
  progress: number;
  maxProgress: number;
  location?: BookLocation;
  bookmarks?: Bookmark[];
  pdfPage?: number;
  pdfPages?: number;
  totalChars?: number;
  readSeconds: number;
  readPages?: number;
  metaLoaded: boolean;
  missing?: boolean;
  /** Stored on the server and not on this device: `uri` is empty until it is downloaded. */
  remote?: boolean;
  error?: string;
};

export type Span = { t: string; i?: 1; b?: 1; m?: 1 };

export type BlockKind = 'p' | 'h1' | 'h2' | 'h3' | 'q' | 'li' | 'hr' | 'img' | 'pre';

export type Block = {
  k: BlockKind;
  s?: Span[];
  src?: string;
  /** Size of the picture in pixels, when its format tells. */
  w?: number;
  h?: number;
  /** What marks a list item instead of a bullet: "3.", or nothing in the paragraphs that follow the first. */
  n?: string;
  c: number;
};

export type Chapter = { title: string; blocks: Block[]; chars: number };

export type BookContent = {
  v: number;
  title: string;
  author?: string;
  chapters: Chapter[];
  totalChars: number;
};

export const CONTENT_VERSION = 7;
export const FINISH_THRESHOLD = 0.8;

export const CHARS_PER_PAGE = 1500;
