import { Minus, Plus } from 'lucide-react-native';
import React from 'react';
import { View } from 'react-native';

import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';

import { Tap } from './tap';
import { Txt } from './txt';

type StepperProps = {
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  label: string;
  id?: string;
  onChange: (value: number) => void;
  fg?: string;
  btnBg?: string;
  valueMinWidth?: number;
};

/** Shared 48x48 dp numeric stepper used across Profile, DailyGoalSettings, and ReaderSettingsSheet. */
export function Stepper({ value, min, max, step, display, label, id, onChange, fg, btnBg, valueMinWidth = 64 }: StepperProps) {
  const p = usePalette();
  const textColor = fg ?? p.text;
  const buttonStyle = {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: btnBg ?? p.raised,
    borderWidth: p.ink ? 1 : 0,
    borderColor: p.text,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  const atMin = value <= min + 1e-6;
  const atMax = value >= max - 1e-6;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Tap
        testID={id ? `${id}-minus` : undefined}
        accessibilityRole="button"
        accessibilityLabel={tx(`Reducir ${label}`, `Decrease ${label}`)}
        disabled={atMin}
        accessibilityState={{ disabled: atMin }}
        feedback="select"
        onPress={() => onChange(Math.max(min, value - step))}
        style={[buttonStyle, { opacity: atMin ? 0.35 : 1 }]}
      >
        <Minus size={16} color={textColor} />
      </Tap>
      <Txt
        testID={id ? `${id}-value` : undefined}
        v="mono"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        accessibilityLabel={`${label}: ${display}`}
        color={textColor}
        style={{ minWidth: valueMinWidth, paddingHorizontal: 4, textAlign: 'center', fontSize: 13.5 }}
      >
        {display}
      </Txt>
      <Tap
        testID={id ? `${id}-plus` : undefined}
        accessibilityRole="button"
        accessibilityLabel={tx(`Aumentar ${label}`, `Increase ${label}`)}
        disabled={atMax}
        accessibilityState={{ disabled: atMax }}
        feedback="select"
        onPress={() => onChange(Math.min(max, value + step))}
        style={[buttonStyle, { opacity: atMax ? 0.35 : 1 }]}
      >
        <Plus size={16} color={textColor} />
      </Tap>
    </View>
  );
}
