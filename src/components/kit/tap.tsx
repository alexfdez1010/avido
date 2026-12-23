import * as Haptics from 'expo-haptics';
import React from 'react';
import { Platform, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, Easing } from 'react-native-reanimated';

import { Pressable } from '@/components/ui/pressable';
import { useSettings } from '@/store/settings';

const APressable = Animated.createAnimatedComponent(Pressable);

export function haptic(kind: 'light' | 'medium' | 'heavy' | 'success' | 'select' = 'light') {
  if (!useSettings.getState().haptics) return;
  // Browsers block vibration before the first tap, and report it as an error.
  if (Platform.OS === 'web' && !navigator.userActivation?.hasBeenActive) return;
  if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  else if (kind === 'select') Haptics.selectionAsync().catch(() => {});
  else
    Haptics.impactAsync(
      kind === 'heavy' ? Haptics.ImpactFeedbackStyle.Heavy : kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light
    ).catch(() => {});
}

type TapProps = Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; scale?: number; feedback?: Parameters<typeof haptic>[0] | false };

/** Lets global.css answer to the mouse. */
const HOVER = Platform.OS === 'web' ? { dataSet: { tap: '' } } : null;

export function Tap({ style, scale = 0.97, feedback = 'light', onPress, onPressIn, onPressOut, children, ...rest }: TapProps) {
  const reduceMotion = useReducedMotion();
  const eink = useSettings((state) => state.eink);
  const s = useSharedValue(1);
  const motion = { duration: reduceMotion || eink ? 0 : 120, easing: Easing.out(Easing.cubic) };
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: reduceMotion || eink ? 1 : s.get() }] }));
  return (
    <APressable
      {...HOVER}
      {...rest}
      onPressIn={(e) => {
        s.set(withTiming(scale, motion));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.set(withTiming(1, motion));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (feedback) haptic(feedback);
        onPress?.(e);
      }}
      style={[style, anim]}
    >
      {children}
    </APressable>
  );
}
