import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import Svg, { Circle, G } from 'react-native-svg';
import { colors } from '../theme';

/** Ring chart: one arc per slice (in order, clockwise from the top), with a label in the middle. */
export function Donut({
  slices,
  size = 190,
  thickness = 26,
  centerTop,
  centerBig,
}: {
  slices: { key: string; amount: number; color: string }[];
  size?: number;
  thickness?: number;
  centerTop?: string;
  centerBig?: string;
}) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const sum = slices.reduce((n, s) => n + Math.max(0, s.amount), 0);
  const gap = slices.length > 1 ? 2 : 0; // a thin gap between arcs
  let start = 0;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.border} strokeWidth={thickness} fill="none" />
          {sum > 0
            ? slices.map(s => {
                const len = (Math.max(0, s.amount) / sum) * c;
                const arc = (
                  <Circle
                    key={s.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    stroke={s.color}
                    strokeWidth={thickness}
                    fill="none"
                    strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                    strokeDashoffset={-start}
                  />
                );
                start += len;
                return arc;
              })
            : null}
        </G>
      </Svg>
      <View style={[StyleSheet.absoluteFill, s.center, { padding: thickness + 6 }]} pointerEvents="none">
        {centerTop ? (
          <Text style={s.top} numberOfLines={1}>
            {centerTop}
          </Text>
        ) : null}
        {centerBig ? (
          <Text style={s.big} numberOfLines={1} adjustsFontSizeToFit>
            {centerBig}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { fontSize: 12, fontWeight: '700', color: colors.sub },
  big: { fontSize: 18, fontWeight: '900', color: colors.text, marginTop: 2 },
});
