import { MAX_PASSWORD, MIN_PASSWORD } from './store';

export type Lang = 'es' | 'en';
export type Problem = 'wrong' | 'locked' | 'token' | 'short' | 'exists' | 'not_configured' | 'client' | 'expired';

export function languageOf(request: Request): Lang {
  return /^\s*es\b/i.test(request.headers.get('Accept-Language') ?? '') ? 'es' : 'en';
}

const PROBLEMS: Record<Problem, [es: string, en: string]> = {
  wrong: ['La contraseña no es correcta.', 'The password is not correct.'],
  locked: ['Demasiados intentos. Espera 15 minutos y vuelve a probar.', 'Too many attempts. Wait 15 minutes and try again.'],
  token: ['El token del servidor no es correcto.', 'The server token is not correct.'],
  short: [`La contraseña necesita entre ${MIN_PASSWORD} y ${MAX_PASSWORD} caracteres.`, `The password needs ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`],
  exists: ['Este servidor ya tiene contraseña. Escríbela para continuar.', 'This server already has a password. Enter it to continue.'],
  not_configured: ['Al servidor le falta TOKEN_HASH.', 'The server is missing TOKEN_HASH.'],
  client: ['La aplicación ha enviado una petición que no es válida. Vuelve a conectarla desde el principio.', 'The application sent a request that is not valid. Connect it again from the start.'],
  expired: ['Este enlace ya no sirve. Pide otro a tu asistente.', 'This link no longer works. Ask your assistant for another one.'],
};

const STYLE = `
:root{color-scheme:light dark;--bg:light-dark(#F3EDE2,#0F0D0A);--surface:light-dark(#FBF7EF,#181511);--text:light-dark(#1B1916,#F3EDE2);
--soft:light-dark(#4A443C,#CFC7B9);--line:light-dark(#8A8070,#6E665B);--ember:light-dark(#147243,#3DD68C);--on:light-dark(#F4FFF8,#06140C);--gold:light-dark(#8C5B00,#F2B544)}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
main{width:100%;max-width:420px;padding:32px 28px;border-radius:24px;background:var(--surface)}
h1{margin:0 0 12px;font:900 30px/1.15 Georgia,serif;letter-spacing:-.02em;text-wrap:balance;overflow-wrap:anywhere}
p{margin:0 0 20px;color:var(--soft);overflow-wrap:anywhere}
label{display:block;margin:0 0 20px;font-weight:600}
small{display:block;margin-top:6px;color:var(--soft);font-size:14px;font-weight:400}
input:not([type=file]){display:block;width:100%;min-height:52px;margin-top:6px;padding:0 14px;border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--text);font:inherit}
button,.drop{display:block;width:100%;min-height:54px;padding:14px 20px;border:0;border-radius:16px;background:var(--ember);color:var(--on);font:700 16px/1.5 system-ui,sans-serif;text-align:center;cursor:pointer}
button[disabled]{opacity:.5;cursor:default}
a{display:block;margin-top:8px;padding:12px;color:var(--soft);text-align:center;border-radius:12px}
:focus-visible,.drop:focus-within{outline:3px solid var(--ember);outline-offset:3px}
[role=alert]{color:var(--gold);font-weight:600}
input[type=file]{position:absolute;width:1px;height:1px;opacity:0}
ul{margin:20px 0 0;padding:0;list-style:none}
li{padding:8px 0;overflow-wrap:anywhere}
li span{display:block;color:var(--soft);font-size:14px}`;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

function page(lang: Lang, title: string, body: string, status: number, script = ''): Response {
  const nonce = crypto.randomUUID();
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} | Ávido</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body><main>${body}</main>${script && `<script nonce="${nonce}">${script}</script>`}</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      // No form-action: browsers would also apply it to the redirect back to the application.
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Strict-Transport-Security': 'max-age=31536000',
    },
  });
}

const alert = (lang: Lang, problem?: Problem) => (problem ? `<p role="alert">${PROBLEMS[problem][lang === 'es' ? 0 : 1]}</p>` : '');

export function problemPage(lang: Lang, problem: Problem, status = 400): Response {
  const title = lang === 'es' ? 'No se puede continuar' : 'Cannot continue';
  return page(lang, title, `<h1>${title}</h1>${alert(lang, problem)}`, status);
}

type SignInPage = { lang: Lang; client: string; destination: string; fields: Record<string, string>; cancel: string; create: boolean; problem?: Problem; status?: number };

/** Asks for the password, or creates it the first time. The request travels in hidden fields. */
export function signInPage({ lang, client, destination, fields, cancel, create, problem, status = 200 }: SignInPage): Response {
  const t = (es: string, en: string) => (lang === 'es' ? es : en);
  const name = client || t('Una aplicación', 'An application');
  const title = t(`Conectar ${client || 'una aplicación'}`, `Connect ${client || 'an application'}`);
  const hidden = Object.entries(fields).map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`).join('');
  const focus = 'autofocus';
  const body = `<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(t(
    `${name} podrá ver tu biblioteca y tu progreso, cambiar tus metas y añadir o eliminar libros. Volverás a ${destination}.`,
    `${name} will be able to see your library and progress, change your goals and add or delete books. You will return to ${destination}.`))}</p>
${alert(lang, problem)}
<form method="post" action="/oauth/authorize">${hidden}
${create ? `<label>${t('Token del servidor', 'Server token')}<input name="server_token" type="password" autocomplete="off" required ${focus}><small>${t('El mismo con el que conectas Ávido. Solo se pide esta vez.', 'The one you connect Ávido with. You are only asked this once.')}</small></label>
<label>${t('Nueva contraseña', 'New password')}<input name="password" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" maxlength="${MAX_PASSWORD}" required><small>${t(`Al menos ${MIN_PASSWORD} caracteres. Guárdala, porque después no se puede cambiar aquí.`, `At least ${MIN_PASSWORD} characters. Save it, because it cannot be changed here later.`)}</small></label>
<button name="action" value="create">${t('Crear contraseña y conectar', 'Create password and connect')}</button>`
    : `<label>${t('Contraseña', 'Password')}<input name="password" type="password" autocomplete="current-password" maxlength="${MAX_PASSWORD}" required ${focus}></label>
<button name="action" value="sign-in">${t('Conectar', 'Connect')}</button>`}
</form>
<a href="${escapeHtml(cancel)}">${t('Cancelar', 'Cancel')}</a>`;
  return page(lang, title, body, status);
}

/** Sends each file as it is, so that the server never holds a whole book in memory. */
const UPLOAD_SCRIPT = `
const input=document.querySelector('input'),list=document.querySelector('ul'),text=JSON.parse(document.querySelector('main div').dataset.text);
input.addEventListener('change',async()=>{
  const files=[...input.files];input.disabled=true;
  for(const file of files){
    const row=document.createElement('li'),state=document.createElement('span');
    row.textContent=file.name;state.textContent=text.sending;row.append(state);list.append(row);
    try{
      const response=await fetch(location.pathname.replace(/\\/*$/,'/')+encodeURIComponent(file.name),{method:'PUT',body:file});
      const answer=await response.json().catch(()=>({}));
      state.textContent=response.ok?(answer.already_there?text.there:text.done):(text[answer.error]||text.failed);
    }catch{state.textContent=text.failed}
  }
  input.value='';input.disabled=false;
});`;

export function uploadPage(lang: Lang): Response {
  const t = (es: string, en: string) => (lang === 'es' ? es : en);
  const title = t('Añadir libros', 'Add books');
  const text = {
    sending: t('Subiendo…', 'Uploading…'),
    done: t('Añadido', 'Added'),
    there: t('Ya estaba en tu biblioteca', 'Already in your library'),
    failed: t('No se ha podido subir', 'Could not be uploaded'),
    invalid: t('El archivo está dañado o no es un libro', 'The file is damaged or is not a book'),
    too_large: t('Pasa de 95 MB', 'It is over 95 MB'),
    not_found: PROBLEMS.expired[lang === 'es' ? 0 : 1],
  };
  return page(lang, title, `<h1>${title}</h1>
<p>${t('EPUB, PDF, TXT o Markdown de hasta 95 MB', 'EPUB, PDF, TXT or Markdown of up to 95 MB')}</p>
<div data-text="${escapeHtml(JSON.stringify(text))}"><label class="drop">${t('Elegir archivos', 'Choose files')}<input type="file" multiple accept=".epub,.pdf,.txt,.md,.markdown"></label></div>
<ul aria-live="polite"></ul>`, 200, UPLOAD_SCRIPT);
}
