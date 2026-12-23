import React, { useImperativeHandle, useLayoutEffect, useRef } from 'react';

import type { VariantProps } from '@gluestack-ui/utils/nativewind-utils';
import { Text as RNText } from 'react-native';
import { fitText, watchText } from './fit.web';
import { textStyle } from './styles';

type ITextProps = React.ComponentProps<typeof RNText> &
  VariantProps<typeof textStyle>;

const Text = React.forwardRef<React.ComponentRef<typeof RNText>, ITextProps>(
  function Text(
    {
      className,
      isTruncated,
      bold,
      underline,
      strikeThrough,
      size = 'md',
      sub,
      italic,
      highlight,
      adjustsFontSizeToFit,
      minimumFontScale = 0.5,
      ...props
    },
    ref
  ) {
    const node = useRef<React.ComponentRef<typeof RNText>>(null);
    useImperativeHandle(ref, () => node.current!, []);
    const lines = props.numberOfLines;
    const scale = adjustsFontSizeToFit && lines === 1 ? minimumFontScale : 1;

    // react-native-web cannot shrink text to fit, and clips glyphs that overhang a line that does fit.
    useLayoutEffect(() => {
      if (lines && node.current) fitText(node.current as unknown as HTMLElement, scale);
    });
    useLayoutEffect(() => {
      if (lines && node.current) return watchText(node.current as unknown as HTMLElement, scale);
    }, [lines, scale]);

    return (
      <RNText
        className={textStyle({
          isTruncated: isTruncated as boolean,
          bold: bold as boolean,
          underline: underline as boolean,
          strikeThrough: strikeThrough as boolean,
          size,
          sub: sub as boolean,
          italic: italic as boolean,
          highlight: highlight as boolean,
          class: className,
        })}
        {...props}
        ref={node}
      />
    );
  }
);

Text.displayName = 'Text';

export { Text };
