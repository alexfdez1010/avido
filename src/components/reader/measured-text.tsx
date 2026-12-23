import React from 'react';
import { Text as RNText, type TextProps } from 'react-native';

/** Visible overflow keeps italic overhangs whole at the edges of the column. */
const unclipped = { overflow: 'visible' } as const;

/** Text that reports the position of its lines through `onTextLayout`. The web needs its own version. */
export const MeasuredText = ({ style, ...rest }: TextProps) => <RNText {...rest} style={[unclipped, style]} />;
