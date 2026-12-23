import type { Alert, AlertButton } from 'react-native';

import { tx } from '@/i18n';
import { useSettings } from '@/store/settings';
import { fonts } from '@/theme/fonts';
import { einkPalette, palettes } from '@/theme/palette';

function text(tag: string, content: string, style: Partial<CSSStyleDeclaration>) {
  const node = document.createElement(tag);
  node.textContent = content;
  Object.assign(node.style, { margin: '0', ...style });
  return node;
}

/** `Alert.alert` for the web, as a native modal dialog with the look of the app. */
export const showAlert: typeof Alert.alert = (title, message, buttons, options) => {
  const { mode, eink } = useSettings.getState();
  const p = eink ? einkPalette : palettes[mode];
  const actions: AlertButton[] = buttons?.length ? buttons : [{ text: tx('Aceptar', 'OK') }];
  const cancel = actions.find((b) => b.style === 'cancel') ?? (actions.length === 1 ? actions[0] : undefined);

  const dialog = document.createElement('dialog');
  dialog.className = 'avido-alert';
  dialog.setAttribute('role', 'alertdialog');
  dialog.style.setProperty('--scrim', p.scrim);
  Object.assign(dialog.style, {
    width: 'min(calc(100vw - 48px), 380px)', maxHeight: '85dvh', boxSizing: 'border-box', margin: 'auto', padding: '24px', overflow: 'auto',
    border: p.ink ? `1.5px solid ${p.text}` : '0', borderRadius: '24px', background: p.surface, color: p.text,
  });

  const heading = text('h2', title, { fontFamily: fonts.display, fontSize: '22px', lineHeight: '27px', fontWeight: 'normal', letterSpacing: '-0.4px' });
  heading.id = `alert-${Date.now().toString(36)}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  dialog.append(heading);
  if (message) {
    const body = text('p', message, { fontFamily: fonts.ui, fontSize: '15px', lineHeight: '22px', color: p.soft, marginTop: '10px', overflowWrap: 'anywhere', whiteSpace: 'pre-line' });
    body.id = `${heading.id}-body`;
    dialog.setAttribute('aria-describedby', body.id);
    dialog.append(body);
  }

  let done = false;
  const close = (after?: () => void) => {
    if (done) return;
    done = true;
    dialog.close();
    dialog.remove();
    after?.();
  };

  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '8px', marginTop: '22px' });
  for (const action of actions) {
    const main = action === actions[actions.length - 1] && actions.length > 1;
    const danger = action.style === 'destructive';
    const button = text('button', action.text ?? tx('Aceptar', 'OK'), {
      minHeight: '48px', padding: '10px 18px', borderRadius: '12px', cursor: 'pointer', fontFamily: fonts.uiBold, fontSize: '14px',
      border: p.ink ? `1.5px solid ${p.text}` : '0',
      background: danger ? (p.ink ? p.text : mode === 'dark' ? '#FF645A' : '#C02E26') : main ? p.ember : p.raised,
      color: danger ? (p.ink ? p.bg : mode === 'dark' ? '#200503' : '#FFFFFF') : main ? p.onEmber : p.text,
    }) as HTMLButtonElement;
    button.type = 'button';
    button.addEventListener('click', () => close(() => action.onPress?.()));
    row.append(button);
    // Focus starts on the action that changes nothing.
    if (action === cancel) button.autofocus = true;
  }
  dialog.append(row);

  // Escape, the Android back gesture and, when allowed, a press outside.
  const dismiss = () => close(() => (cancel ? cancel.onPress?.() : options?.onDismiss?.()));
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (cancel || options?.cancelable) dismiss();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && options?.cancelable) close(() => options.onDismiss?.());
  });
  dialog.addEventListener('close', dismiss);
  document.body.append(dialog);
  dialog.showModal();
};

/** Takes the place of the empty Alert of react-native-web, so `Alert.alert` works too. */
const WebAlert = { alert: showAlert };
export default WebAlert;
