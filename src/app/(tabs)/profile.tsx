import { Bell, BookMarked, Clock, Contrast, Download, FolderOpen, Mail, Moon, Pencil, Shield, Sun, Upload, Vibrate } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, Linking, View } from 'react-native';

import { Card, Cta, PageHeader, Screen, SectionTitle, Sheet, Stepper, Tap, Txt } from '@/components/kit';
import { Miga } from '@/components/mascot/miga';
import { DailyGoalSettings } from '@/components/profile/daily-goal-settings';
import { Input, InputField } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { usePalette } from '@/hooks/use-palette';
import { isEs, LOCALE, plural, tx } from '@/i18n';
import { pickFolder } from '@/lib/library';
import { scheduleReminders } from '@/lib/notifications';
import { exportProgress, importProgress, pickProgressBackup } from '@/lib/progress-transfer';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { fonts } from '@/theme/fonts';

type Appearance = 'light' | 'dark' | 'eink';

function Row({
  icon,
  title,
  hint,
  right,
  onPress,
  disabled,
  testID,
}: {
  icon: React.ReactNode;
  title: string;
  hint?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const hasRight = right != null;
  const body = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        ...(hasRight ? { flexWrap: 'wrap' as const, alignContent: 'center' as const } : {}),
        gap: 14,
        minHeight: 56,
        paddingVertical: 12,
      }}
    >
      <View style={{ width: 24, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 120, justifyContent: 'center' }}>
        <Txt v="label">{title}</Txt>
        {!!hint && (
          <Txt v="caption" tone="muted" numberOfLines={2}>
            {hint}
          </Txt>
        )}
      </View>
      {right}
    </View>
  );
  return onPress ? (
    <Tap testID={testID} disabled={disabled} accessibilityState={{ disabled }} onPress={onPress} scale={0.99} style={{ opacity: disabled ? 0.5 : 1 }}>
      {body}
    </Tap>
  ) : (
    body
  );
}

export default function Profile() {
  const p = usePalette();
  const [active, setActive] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const openExternal = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(tx('No se pudo abrir el enlace', 'Could not open the link'), url);
    }
  };
  const transferError = () => Alert.alert(
    tx('No se pudo completar la copia', 'Could not complete the backup'),
    tx('Comprueba que el archivo sea una copia de Ávido válida y que haya espacio disponible. Tus datos actuales se conservan si el archivo no es válido.', 'Check that the file is a valid Ávido backup and that storage is available. Invalid files leave your current data unchanged.')
  );
  const exportBackup = async () => {
    setTransferring(true);
    try {
      if (await exportProgress()) Alert.alert(tx('Copia guardada', 'Backup saved'), tx('El archivo de progreso se ha guardado en la carpeta que has elegido.', 'The progress file was saved in your chosen folder.'));
    } catch {
      transferError();
    } finally {
      setTransferring(false);
    }
  };
  const importBackup = async () => {
    setTransferring(true);
    try {
      const backup = await pickProgressBackup();
      if (!backup) {
        setTransferring(false);
        return;
      }
      const bookCount = `${backup.books.length} ${plural(backup.books.length, ['libro', 'libros'], ['book', 'books'])}`;
      Alert.alert(
        tx('¿Restaurar el progreso?', 'Restore progress?'),
        tx(
          `Copia del ${new Date(backup.exportedAt).toLocaleDateString(LOCALE)} con ${bookCount}. Reemplazará el progreso, el historial, los logros y los objetivos actuales. Los archivos de tus libros se conservan.`,
          `Backup from ${new Date(backup.exportedAt).toLocaleDateString(LOCALE)} with ${bookCount}. This replaces current progress, history, achievements and goals. Your book files are kept.`
        ),
        [
          { text: tx('Cancelar', 'Cancel'), style: 'cancel', onPress: () => setTransferring(false) },
          {
            text: tx('Restaurar', 'Restore'),
            style: 'destructive',
            onPress: async () => {
              try {
                await importProgress(backup);
                Alert.alert(tx('Progreso restaurado', 'Progress restored'), tx('Si faltan libros, selecciona su carpeta. Se reconocerán por su nombre y tamaño.', 'If books are missing, select their folder. Books are matched by filename and size.'));
              } catch {
                transferError();
              } finally {
                setTransferring(false);
              }
            },
          },
        ],
        { cancelable: false }
      );
    } catch {
      transferError();
      setTransferring(false);
    }
  };
  useFocusEffect(useCallback(() => { setActive(true); return () => setActive(false); }, []));
  const s = useSettings();
  const folderName = useLibrary((l) => l.folderName);
  const folderUri = useLibrary((l) => l.folderUri);
  const sw = (v: boolean, on: (v: boolean) => void) => <Switch value={v} onValueChange={on} trackColor={{ false: p.line, true: p.ember }} thumbColor="#fff" />;

  const appearance: Appearance = s.eink ? 'eink' : s.mode;
  const setAppearance = (next: Appearance) => {
    if (next === 'eink') {
      s.set({
        eink: true,
        reader: { ...s.reader, theme: 'eink', layout: 'paged' as const, turnStyle: 'none' as const },
      });
    } else {
      s.set({
        eink: false,
        mode: next,
        reader: {
          ...s.reader,
          theme: s.reader.theme === 'eink' ? (next === 'light' ? 'paper' : 'night') : s.reader.theme,
          turnStyle: s.reader.turnStyle === 'none' ? 'slide' : s.reader.turnStyle,
        },
      });
    }
  };

  const appearanceOptions: { id: Appearance; label: string; Icon: typeof Sun }[] = [
    { id: 'light', label: tx('Claro', 'Light'), Icon: Sun },
    { id: 'dark', label: tx('Oscuro', 'Dark'), Icon: Moon },
    { id: 'eink', label: 'E-ink', Icon: Contrast },
  ];

  return (
    <Screen>
      <PageHeader
        title={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Tap
              testID="profile-edit-name"
              accessibilityRole="button"
              accessibilityLabel={tx('Cambiar nombre de lector', 'Edit reader name')}
              onPress={() => {
                setNameDraft(s.name);
                setEditingName(true);
              }}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}
            >
              <Txt v="display" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ flexShrink: 1 }}>
                {s.name || tx('Lector', 'Reader')}
              </Txt>
              <Pencil size={16} color={p.muted} />
            </Tap>
            <Miga size={64} active={active} interactive />
          </View>
        }
      />

      <SectionTitle first>{tx('Retos', 'Challenges')}</SectionTitle>
      <Card style={{ paddingVertical: 6 }}>
        <DailyGoalSettings />
        <Row
          icon={<BookMarked size={17} color={p.gold} />}
          title={tx('Libros este año', 'Books this year')}
          right={<Stepper value={s.yearlyGoal} step={1} min={1} max={200} display={`${s.yearlyGoal}`} label={tx('libros al año', 'books per year')} valueMinWidth={48} onChange={(v) => s.set({ yearlyGoal: v })} />}
        />
      </Card>

      <SectionTitle>{tx('Copia de progreso', 'Progress backup')}</SectionTitle>
      <Card style={{ paddingVertical: 6 }}>
        <Row testID="progress-export" disabled={transferring} icon={<Upload size={17} color={p.soft} />} title={tx('Exportar progreso', 'Export progress')} onPress={exportBackup} />
        <Row testID="progress-import" disabled={transferring} icon={<Download size={17} color={p.soft} />} title={tx('Importar progreso', 'Import progress')} onPress={importBackup} />
      </Card>
      <Txt v="caption" tone="muted" style={{ marginTop: 10 }} accessibilityLiveRegion="polite">
        {transferring ? tx('Preparando copia…', 'Preparing backup…') : tx('Posiciones, datos, logros y metas. Los archivos de libros no se incluyen.', 'Positions, stats, achievements and goals. Book files are not included.')}
      </Txt>

      <SectionTitle>{tx('Ajustes', 'Settings')}</SectionTitle>
      <Card style={{ paddingVertical: 6, gap: 4 }}>
        <View style={{ paddingVertical: 10, gap: 10 }}>
          <Txt v="caption" tone="muted">
            {tx('Apariencia', 'Appearance')}
          </Txt>
          <View style={{ flexDirection: 'row', padding: 4, gap: 4, borderRadius: 14, backgroundColor: p.raised }}>
            {appearanceOptions.map(({ id, label, Icon }) => {
              const on = appearance === id;
              return (
                <Tap
                  key={id}
                  testID={`profile-appearance-${id}`}
                  feedback="select"
                  scale={0.98}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setAppearance(id)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    backgroundColor: on ? p.surface : 'transparent',
                    borderWidth: on && p.ink ? 1 : 0,
                    borderColor: p.text,
                  }}
                >
                  <Icon size={15} color={on ? (p.ink ? p.text : p.ember) : p.muted} />
                  <Txt v="label" numberOfLines={1} color={on ? p.text : p.muted} style={{ fontSize: 13.5, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
                    {label}
                  </Txt>
                </Tap>
              );
            })}
          </View>
        </View>
        <Row icon={<FolderOpen size={17} color={p.soft} />} title={tx('Carpeta de libros', 'Books folder')} hint={folderUri?.startsWith('file:///storage/') ? tx('Selecciona de nuevo para limitar el acceso', 'Select again to limit file access') : folderName ?? tx('Sin seleccionar', 'Not selected')} onPress={pickFolder} right={<Txt v="label" tone="ember">{tx('Cambiar', 'Change')}</Txt>} />
        <Row
          icon={<Bell size={17} color={p.soft} />}
          title={tx('Recordatorios', 'Reminders')}
          right={sw(s.reminders, (v) => {
            s.set({ reminders: v });
            setTimeout(scheduleReminders, 0);
          })}
        />
        {s.reminders && (
          <Row
            icon={<Clock size={17} color={p.soft} />}
            title={tx('Hora del aviso', 'Reminder time')}
            right={
              <Stepper
                value={s.reminderHour}
                step={1}
                min={6}
                max={23}
                display={`${String(s.reminderHour).padStart(2, '0')}:00`}
                label={tx('hora del aviso', 'reminder hour')}
                onChange={(v) => {
                  s.set({ reminderHour: v });
                  setTimeout(scheduleReminders, 0);
                }}
              />
            }
          />
        )}
        <Row icon={<Vibrate size={17} color={p.soft} />} title={tx('Vibración', 'Vibration')} right={sw(s.haptics, (v) => s.set({ haptics: v }))} />
      </Card>

      <SectionTitle>{tx('Acerca de Ávido', 'About Ávido')}</SectionTitle>
      <Card style={{ paddingVertical: 6 }}>
        <Row testID="privacy-policy" icon={<Shield size={17} color={p.soft} />} title={tx('Política de privacidad', 'Privacy policy')} onPress={() => openExternal(`https://avido.alejandrofernandezcamello.me/${isEs ? 'es' : 'en'}/privacy/`)} />
        <Row icon={<Mail size={17} color={p.soft} />} title={tx('Soporte', 'Support')} hint="apps_alejandro@proton.me" onPress={() => openExternal('mailto:apps_alejandro@proton.me')} />
      </Card>

      <Sheet open={editingName} onClose={() => setEditingName(false)}>
        <View style={{ width: '100%', paddingTop: 8, gap: 16 }}>
          <Txt v="title">{tx('Tu nombre', 'Your name')}</Txt>
          <Input style={{ borderWidth: 1, borderRadius: 14, borderColor: p.line, backgroundColor: p.bg, minHeight: 54, height: 'auto', paddingVertical: 4 }}>
            <InputField
              value={nameDraft}
              onChangeText={setNameDraft}
              placeholder={tx('Lector', 'Reader')}
              placeholderTextColor={p.muted}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => {
                s.set({ name: nameDraft.trim() });
                setEditingName(false);
              }}
              style={{ fontFamily: fonts.ui, fontSize: 17, color: p.text }}
            />
          </Input>
          <Cta
            label={tx('Guardar', 'Save')}
            onPress={() => {
              s.set({ name: nameDraft.trim() });
              setEditingName(false);
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
