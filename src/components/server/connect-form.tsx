import { Eye, EyeOff } from 'lucide-react-native';
import React, { useRef, useState } from 'react';
import { Linking, type TextInput, View } from 'react-native';

import { Cta, Tap, Txt } from '@/components/kit';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';
import { connectServer, errorCode } from '@/lib/server';
import type { ServerErrorCode } from '@/lib/server/types';
import { useServer } from '@/store/server';
import { fonts } from '@/theme/fonts';

import { serverMessage } from './messages';

const GUIDE = 'https://github.com/alexfdez1010/avido/blob/main/docs/self-hosting.md';

/** Address and token of the reader's own server. The token is only kept encrypted, once it works. */
export function ConnectForm({ onConnected }: { onConnected: () => void }) {
  const p = usePalette();
  const known = useServer((s) => s.url);
  const [url, setUrl] = useState(known ?? '');
  const [token, setToken] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ code?: ServerErrorCode } | null>(null);
  const tokenField = useRef<TextInput>(null);
  const ready = !!url.trim() && !!token.trim();

  const connect = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await connectServer(url, token);
      setToken('');
      onConnected();
    } catch (error) {
      setProblem({ code: errorCode(error) });
    } finally {
      setBusy(false);
    }
  };

  const box = { borderWidth: 1, borderRadius: 14, borderColor: p.ink ? p.text : p.line, backgroundColor: p.bg, minHeight: 54, height: 'auto' as const, paddingVertical: 4 };
  const field = { fontFamily: fonts.ui, fontSize: 16, color: p.text };
  const shared = { autoCapitalize: 'none' as const, autoCorrect: false, spellCheck: false, editable: !busy, placeholderTextColor: p.muted };
  return (
    <View style={{ width: '100%', gap: 16 }}>
      <View style={{ gap: 6 }}>
        <Txt v="label">{tx('Dirección', 'Address')}</Txt>
        <Input style={box}>
          <InputField
            {...shared}
            testID="server-url"
            accessibilityLabel={tx('Dirección del servidor', 'Server address')}
            // Uncontrolled: feeding the text back while a keyboard composes it repeats letters.
            defaultValue={known}
            onChangeText={setUrl}
            placeholder="https://"
            keyboardType="url"
            inputMode="url"
            autoComplete="off"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => tokenField.current?.focus()}
            style={field}
          />
        </Input>
      </View>
      <View style={{ gap: 6 }}>
        <Txt v="label">Token</Txt>
        <Input style={[box, { paddingRight: 0 }]}>
          <InputField
            {...shared}
            ref={tokenField as never}
            testID="server-token"
            accessibilityLabel={tx('Token del servidor', 'Server token')}
            onChangeText={setToken}
            placeholder="avido_"
            secureTextEntry={!visible}
            autoComplete="off"
            importantForAutofill="no"
            returnKeyType="go"
            onSubmitEditing={connect}
            style={field}
          />
          <InputSlot
            testID="server-token-visibility"
            accessibilityRole="button"
            accessibilityLabel={visible ? tx('Ocultar token', 'Hide token') : tx('Mostrar token', 'Show token')}
            onPress={() => setVisible(!visible)}
            style={{ width: 48, height: 48, justifyContent: 'center' }}
          >
            {visible ? <EyeOff size={18} color={p.muted} /> : <Eye size={18} color={p.muted} />}
          </InputSlot>
        </Input>
      </View>
      {problem && (
        <Txt testID="server-error" v="body" tone="gold" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {serverMessage(problem.code)}
        </Txt>
      )}
      <Cta label={busy ? tx('Conectando…', 'Connecting…') : tx('Conectar', 'Connect')} loading={busy} disabled={!ready} onPress={connect} />
      <Tap testID="server-guide" accessibilityRole="link" onPress={() => Linking.openURL(GUIDE).catch(() => {})} style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Txt v="label" tone="soft">{tx('Cómo crear tu servidor', 'How to set up your server')}</Txt>
      </Tap>
    </View>
  );
}
