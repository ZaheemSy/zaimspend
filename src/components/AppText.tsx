import React, { forwardRef } from 'react';
import { Text as RNText, TextProps } from 'react-native';
import { DIRHAM } from '../utils/money';

/** The Dirham sign in the app's own font (android/app/src/main/assets/fonts/Dirham.ttf, Dirham_bold.ttf for bold text). */
const SIGN = { fontFamily: 'Dirham' };

function withSign(node: React.ReactNode): React.ReactNode {
  if (typeof node === 'string') {
    if (!node.includes(DIRHAM)) return node;
    const parts = node.split(DIRHAM);
    const out: React.ReactNode[] = [];
    parts.forEach((p, i) => {
      if (i > 0) {
        out.push(
          <RNText key={`d${i}`} style={SIGN}>
            {DIRHAM}
          </RNText>,
        );
      }
      if (p) out.push(p);
    });
    return out;
  }
  // Leave the children as they are unless a string in them has the sign (a new array would need keys).
  if (Array.isArray(node) && node.some(c => typeof c === 'string' && c.includes(DIRHAM))) {
    return node.map((c, i) => <React.Fragment key={i}>{withSign(c)}</React.Fragment>);
  }
  return node;
}

/**
 * Use this instead of react-native's Text everywhere: same props, but the Dirham sign (U+20C3, from `formatMoney`)
 * is drawn with the Dirham font, because phone fonts do not have it yet. Nested spans inherit size, colour and weight.
 */
export const Text = forwardRef<React.ComponentRef<typeof RNText>, TextProps>(function AppText(props, ref) {
  return (
    <RNText ref={ref} {...props}>
      {withSign(props.children)}
    </RNText>
  );
});
