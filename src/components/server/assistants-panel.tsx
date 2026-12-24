import { Check, Copy, Eye, EyeOff, X } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';

import { Cta, Tap, Txt } from '@/components/kit';
import type { McpState } from '@/components/profile/mcp-row.web';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { usePalette } from '@/hooks/use-palette';
import { LOCALE, tx } from '@/i18n';
import { errorCode } from '@/lib/server';
import { createMcpPassword, disconnectMcp, MAX_MCP_PASSWORD, type McpConnection, type McpSettings, MIN_MCP_PASSWORD } from '@/lib/server/mcp';
import { showAlert } from '@/platform/alert';
import { fonts } from '@/theme/fonts';

import { serverMessage } from './messages';

const GUIDE = 'https://github.com/alexfdez1010/avido/blob/main/docs/self-hosting.md';

type Reload = () => Promise<void>;

/** Password, address and connections of the MCP server. Only on web. */
export function AssistantsPanel({ state, reload }: { state: McpState; reload: Reload }) {
  const p = usePalette();
  return (
    <View testID="assistants" style={{ width: '100%', paddingTop: 8, gap: 20 }}>
      <Txt v="title" accessibilityRole="header">{tx('Asistentes de IA', 'AI assistants')}</Txt>
      {state.kind === 'loading' && <ActivityIndicator color={p.ember} style={{ minHeight: 120 }} />}
      {state.kind === 'failed' && (
        <>
          <Txt tone="gold" accessibilityRole="alert">{serverMessage(state.code)}</Txt>
          <Cta kind="quiet" label={tx('Reintentar', 'Try again')} onPress={() => void reload()} />
        </>
      )}
      {state.kind === 'outdated' && (
        <>
          <Txt tone="soft">{tx('Actualiza tu servidor para conectar asistentes.', 'Update your server to connect assistants.')}</Txt>
          <Cta kind="quiet" label={tx('Cómo actualizarlo', 'How to update it')} onPress={() => void Linking.openURL(`${GUIDE}#update-the-server`)} />
        </>
      )}
      {state.kind === 'ready' && (state.settings.password
        ? <Connect settings={state.settings} reload={reload} />
        : <CreatePassword reload={reload} />)}
    </View>
  );
}

function CreatePassword({ reload }: { reload: Reload }) {
  const p = usePalette();
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const ready = password.length >= MIN_MCP_PASSWORD;

  const create = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await createMcpPassword(password);
      await reload();
    } catch (error) {
      // Somebody created it meanwhile, on another device or while connecting an assistant.
      if (errorCode(error) === 'conflict') await reload();
      else setProblem(serverMessage(errorCode(error)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Txt tone="soft">{tx('Podrán consultar tu progreso, cambiar tus metas y añadir o eliminar libros.', 'They will be able to see your progress, change your goals and add or delete books.')}</Txt>
      <View style={{ gap: 6 }}>
        <Txt v="label">{tx('Nueva contraseña', 'New password')}</Txt>
        <Input style={{ borderWidth: 1, borderRadius: 14, borderColor: p.ink ? p.text : p.line, backgroundColor: p.bg, minHeight: 54, height: 'auto', paddingVertical: 4, paddingRight: 0 }}>
          <InputField
            testID="mcp-password"
            accessibilityLabel={tx('Nueva contraseña', 'New password')}
            onChangeText={setPassword}
            secureTextEntry={!visible}
            maxLength={MAX_MCP_PASSWORD}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            editable={!busy}
            returnKeyType="go"
            onSubmitEditing={create}
            style={{ fontFamily: fonts.ui, fontSize: 16, color: p.text }}
          />
          <InputSlot
            accessibilityRole="button"
            accessibilityLabel={visible ? tx('Ocultar contraseña', 'Hide password') : tx('Mostrar contraseña', 'Show password')}
            onPress={() => setVisible(!visible)}
            style={{ width: 48, height: 48, justifyContent: 'center' }}
          >
            {visible ? <EyeOff size={18} color={p.muted} /> : <Eye size={18} color={p.muted} />}
          </InputSlot>
        </Input>
        <Txt v="caption" tone="muted">
          {tx(`Al menos ${MIN_MCP_PASSWORD} caracteres. Cada asistente te la pedirá al conectarse. Guárdala, porque no podrás cambiarla aquí.`, `At least ${MIN_MCP_PASSWORD} characters. Each assistant asks for it when connecting. Save it, because you cannot change it here.`)}
        </Txt>
      </View>
      {!!problem && <Txt tone="gold" accessibilityRole="alert">{problem}</Txt>}
      <Cta label={tx('Crear contraseña', 'Create password')} loading={busy} disabled={!ready} onPress={create} />
    </>
  );
}

type ClientId = 'claude' | 'chatgpt' | 'terminal' | 'other';
type Guide = { id: ClientId; name: string; steps: string[]; commands?: { name: string; text: string }[] };

const guides = (url: string): Guide[] => [
  {
    id: 'claude', name: 'Claude', steps: [
      tx('En Claude, abre Personalizar y luego Conectores', 'In Claude, open Customize and then Connectors'),
      tx('Añade un conector personalizado y pega la dirección', 'Add a custom connector and paste the address'),
      tx('Pulsa Conectar y escribe tu contraseña', 'Press Connect and enter your password'),
    ],
  },
  {
    id: 'chatgpt', name: 'ChatGPT', steps: [
      tx('En los ajustes de ChatGPT, abre Aplicaciones y activa el modo desarrollador en los ajustes avanzados', 'In ChatGPT settings, open Apps and turn on developer mode in the advanced settings'),
      tx('Crea una aplicación, pega la dirección y elige OAuth', 'Create an app, paste the address and choose OAuth'),
      tx('Escribe tu contraseña', 'Enter your password'),
    ],
  },
  {
    id: 'terminal', name: 'Terminal', steps: [], commands: [
      { name: 'Claude Code', text: `claude mcp add --transport http avido ${url}` },
      { name: 'Codex', text: `codex mcp add avido --url ${url}` },
    ],
  },
  {
    id: 'other', name: tx('Otro', 'Other'), steps: [
      tx('Añade un servidor MCP remoto de tipo HTTP', 'Add a remote MCP server of type HTTP'),
      tx('Pega la dirección y elige OAuth si te lo pregunta', 'Paste the address and choose OAuth if asked'),
      tx('Escribe tu contraseña', 'Enter your password'),
    ],
  },
];

function Connect({ settings: { url, connections }, reload }: { settings: McpSettings; reload: Reload }) {
  const p = usePalette();
  const [selected, setSelected] = useState<ClientId>('claude');
  const list = guides(url);
  const guide = list.find(({ id }) => id === selected) ?? list[0];
  return (
    <>
      {connections.length > 0 && (
        <View style={{ gap: 4 }}>
          <Txt v="headline" accessibilityRole="header">{tx('Conectados', 'Connected')}</Txt>
          {connections.map((connection) => <Connection key={connection.id} connection={connection} reload={reload} />)}
        </View>
      )}
      <View style={{ gap: 8 }}>
        <Txt v="headline" accessibilityRole="header">{tx('Dirección', 'Address')}</Txt>
        <CopyBox testID="mcp-url" text={url} label={tx('Copiar dirección', 'Copy address')} />
      </View>
      <View style={{ gap: 14 }}>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', padding: 4, gap: 4, borderRadius: 14, backgroundColor: p.raised }}>
          {list.map(({ id, name }) => {
            const on = id === selected;
            return (
              <Tap
                key={id}
                testID={`mcp-client-${id}`}
                feedback="select"
                scale={0.98}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setSelected(id)}
                style={{ flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.surface : 'transparent', borderWidth: on && p.ink ? 1 : 0, borderColor: p.text }}
              >
                <Txt v="label" numberOfLines={1} color={on ? p.text : p.muted} style={{ fontSize: 13.5, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>{name}</Txt>
              </Tap>
            );
          })}
        </View>
        {guide.steps.map((step, index) => (
          <View key={step} style={{ flexDirection: 'row', gap: 12 }}>
            <Txt tone="ember" style={{ width: 16, fontFamily: fonts.uiBold }}>{index + 1}</Txt>
            <Txt tone="soft" style={{ flex: 1 }}>{step}</Txt>
          </View>
        ))}
        {guide.commands?.map(({ name, text }) => (
          <View key={name} style={{ gap: 6 }}>
            <Txt v="label">{name}</Txt>
            <CopyBox text={text} label={tx(`Copiar comando de ${name}`, `Copy ${name} command`)} />
          </View>
        ))}
      </View>
    </>
  );
}

function CopyBox({ text, label, testID }: { text: string; label: string; testID?: string }) {
  const p = usePalette();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      showAlert(tx('No se ha podido copiar', 'Could not copy'), text);
    }
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: p.bg, borderWidth: p.ink ? 1 : 0, borderColor: p.text, paddingLeft: 14 }}>
      <Txt testID={testID} v="mono" selectable style={{ flex: 1, paddingVertical: 14, fontSize: 13, lineHeight: 19, wordBreak: 'break-word' } as never}>{text}</Txt>
      <Tap accessibilityRole="button" accessibilityLabel={copied ? tx('Copiado', 'Copied') : label} onPress={copy} style={{ width: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}>
        {copied ? <Check size={18} color={p.ember} /> : <Copy size={18} color={p.soft} />}
      </Tap>
    </View>
  );
}

function Connection({ connection: { id, name, lastUsedAt }, reload }: { connection: McpConnection; reload: Reload }) {
  const p = usePalette();
  const used = new Date(lastUsedAt).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const disconnect = () => showAlert(
    tx(`¿Desconectar ${name}?`, `Disconnect ${name}?`),
    tx('Dejará de tener acceso a tu biblioteca.', 'It will no longer have access to your library.'),
    [
      { text: tx('Cancelar', 'Cancel'), style: 'cancel' },
      {
        text: tx('Desconectar', 'Disconnect'), style: 'destructive', onPress: () => void disconnectMcp(id).then(reload).catch((error) =>
          showAlert(tx('No se ha podido desconectar', 'Could not disconnect'), serverMessage(errorCode(error)))),
      },
    ]
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56 }}>
      <View style={{ flex: 1 }}>
        <Txt v="label" numberOfLines={2}>{name}</Txt>
        <Txt v="caption" tone="muted">{tx(`Último uso el ${used}`, `Last used ${used}`)}</Txt>
      </View>
      <Tap accessibilityRole="button" accessibilityLabel={tx(`Desconectar ${name}`, `Disconnect ${name}`)} onPress={disconnect} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
        <X size={18} color={p.muted} />
      </Tap>
    </View>
  );
}
