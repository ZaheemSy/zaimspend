import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import { Text } from './AppText';
import { Icon } from './Icon';
import { colors, radius, shadow } from '../theme';

export interface SlidingTab<K extends string> {
  k: K;
  label: string;
  icon?: string;
  /** Filled look: the highlight takes this colour and the chosen tab's text turns white. */
  color?: string;
  /** Filled look: colour of this tab's text / icon when not chosen (default grey). */
  idleColor?: string;
}

/**
 * Pill tabs whose highlight slides to the tab you tap (used for every tab bar / switch in the app).
 * Light look (default): white highlight on beige. Filled look: give each tab a `color`.
 */
export function SlidingTabs<K extends string>({
  tabs,
  value,
  onChange,
  activeIconColor = colors.warn,
  style,
  tabStyle,
  textStyle,
  thumbStyle,
  iconSize = 15,
}: {
  tabs: readonly SlidingTab<K>[];
  value: K;
  onChange: (k: K) => void;
  /** Light look: icon colour of the chosen tab. */
  activeIconColor?: string;
  style?: StyleProp<ViewStyle>;
  tabStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  thumbStyle?: StyleProp<ViewStyle>;
  iconSize?: number;
}) {
  const [tabW, setTabW] = useState(0);
  const index = Math.max(0, tabs.findIndex(t => t.k === value));
  // Highlight position in pixels. The slide starts right from the tap (before the new tab's content renders).
  const x = useRef(new Animated.Value(0)).current;
  const target = useRef(-1);
  const pad = useRef(PAD);

  const slideTo = (i: number, w = tabW) => {
    if (w <= 0 || target.current === i) return;
    target.current = i;
    Animated.spring(x, { toValue: i * w, useNativeDriver: true, speed: 14, bounciness: 5 }).start();
  };

  // Value changed from outside (not by a tap here)
  useEffect(() => {
    slideTo(index);
  });

  const chosen = tabs[index];
  const filled = !!chosen?.color;

  return (
    <View
      style={[s.wrap, style]}
      onLayout={e => {
        const flat = StyleSheet.flatten([s.wrap, style]);
        const p = typeof flat?.padding === 'number' ? flat.padding : PAD;
        pad.current = p;
        const w = (e.nativeEvent.layout.width - p * 2) / tabs.length;
        setTabW(w);
        target.current = index;
        x.setValue(index * w);
      }}>
      {tabW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            s.thumb,
            { top: pad.current, bottom: pad.current, left: pad.current, width: tabW, transform: [{ translateX: x }] },
            filled ? { backgroundColor: chosen.color, elevation: 0, shadowOpacity: 0 } : null,
            thumbStyle,
          ]}
        />
      ) : null}
      {tabs.map((t, i) => {
        const on = i === index;
        const tint = t.color ? (on ? '#FFFFFF' : t.idleColor ?? colors.sub) : on ? colors.text : colors.sub;
        const iconTint = t.color ? tint : on ? activeIconColor : colors.sub;
        return (
          <Pressable
            key={t.k}
            onPress={() => {
              slideTo(i);
              if (!on) onChange(t.k);
            }}
            style={[s.tab, tabStyle]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}>
            {t.icon ? <Icon name={t.icon} size={iconSize} color={iconTint} /> : null}
            <Text style={[s.text, t.icon ? { marginLeft: 6 } : null, textStyle, { color: tint }]} numberOfLines={1}>
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const PAD = 4;

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: '#F4ECE4', borderRadius: radius.pill, padding: PAD, marginBottom: 6 },
  thumb: { position: 'absolute', borderRadius: radius.pill, backgroundColor: colors.card, ...shadow },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  text: { fontSize: 13, fontWeight: '700', color: colors.sub, flexShrink: 1 },
});
