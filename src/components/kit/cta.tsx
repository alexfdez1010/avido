import React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button, ButtonText } from '@/components/ui/button';
import { usePalette } from '@/hooks/use-palette';
import { fonts } from '@/theme/fonts';

import { haptic } from './tap';

type Props = {
  label: string;
  onPress?: () => void;
  kind?: 'primary' | 'ghost' | 'quiet';
  icon?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
};

export function Cta({ label, onPress, kind = 'primary', icon, loading, disabled, compact }: Props) {
  const p = usePalette();
  const bg = kind === 'primary' ? p.ember : kind === 'ghost' ? 'transparent' : p.raised;
  const fg = kind === 'primary' ? p.onEmber : p.text;
  return (
    <Button
      onPress={() => {
        haptic('medium');
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      isDisabled={disabled || loading}
      style={{
        backgroundColor: bg,
        borderRadius: compact ? 12 : 16,
        minHeight: compact ? 48 : 56,
        height: 'auto',
        paddingVertical: 12,
        borderCurve: 'continuous',
        paddingHorizontal: compact ? 16 : 24,
        borderWidth: kind === 'ghost' || (p.ink && kind === 'quiet') ? 1.5 : 0,
        borderColor: p.ink ? p.text : p.line,
        opacity: disabled ? 0.45 : 1,
        gap: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <View>{icon}</View> : null}
      <ButtonText style={{ overflow: 'visible', color: fg, fontFamily: fonts.uiBold, fontSize: compact ? 14 : 16, letterSpacing: -0.1, fontWeight: undefined, flexShrink: 1, textAlign: 'center' }}>{label}</ButtonText>
    </Button>
  );
}
