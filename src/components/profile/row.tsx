import React from 'react';
import { View } from 'react-native';

import { Tap, Txt } from '@/components/kit';

export function Row({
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
