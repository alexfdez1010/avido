import { addBook } from './add';
import type { Env } from './env';
import { ApiError, contentLength, json } from './http';
import { ToolError } from './library';
import { languageOf, problemPage, uploadPage } from './oauth/pages';
import { authStore } from './oauth/store';

export const UPLOAD_PATH = '/upload/';

/** `/upload/<ticket>` is a page for people, and `PUT /upload/<ticket>/<file name>` is for programs such as curl. */
export async function handleUpload(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const [, ticket = '', name = ''] = /^\/upload\/([\w-]{43})(?:\/([^/]*))?$/.exec(new URL(request.url).pathname) ?? [];
  if (request.method === 'GET') {
    const lang = languageOf(request);
    return ticket && !name && (await authStore(env).checkUpload(ticket, false)) ? uploadPage(lang) : problemPage(lang, 'expired', 404);
  }
  if (request.method !== 'PUT') throw new ApiError('method_not_allowed');
  if (!ticket) throw new ApiError('not_found');
  let fileName: string;
  try {
    fileName = decodeURIComponent(name);
  } catch {
    throw new ApiError('invalid');
  }
  const size = contentLength(request.headers);
  if (!fileName || size === undefined) throw new ApiError('invalid');
  if (!(await authStore(env).checkUpload(ticket, true))) throw new ApiError('not_found');
  try {
    const book = await addBook(env, ctx, fileName, request.body, size);
    return json({ id: book.id, title: book.title, author: book.author, already_there: book.alreadyThere }, 201);
  } catch (error) {
    // The file is stored, and devices list the files that the progress does not mention.
    if (error instanceof ToolError) throw new ApiError('conflict');
    throw error;
  }
}
