import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Icon } from './Icon';
import { colors, radius, shadow } from '../theme';

/** "My Book" title + boy holding the Cash in / Cash out card ("My Book Cashflow Guide" picture, edges trimmed). */
export const BOOK_ART = require('../assets/book-hero.png');
/** Boy holding an open wallet ("Smiling Boy with Open Leather Wallet", edges trimmed). */
export const WALLET_ART = require('../assets/wallet-hero.png');

/**
 * Top card of a book page (and a wallet page, with `art` / `icon` / `note`): cream card with a yellow
 * balance card on the left (balance, cash in | cash out boxes) and the picture on the right.
 */
export function BookHero({
  label,
  balance,
  inLabel,
  inValue,
  outLabel,
  outValue,
  art = BOOK_ART,
  icon = 'book-open',
  note,
}: {
  label: string;
  balance: string;
  inLabel: string;
  inValue: string;
  outLabel: string;
  outValue: string;
  art?: number;
  icon?: string;
  /** Small extra line under the boxes (e.g. "Removed AED 50.00"). */
  note?: string;
}) {
  // Size of the yellow card, so the gradient is drawn exactly over it (percent sizes in Svg came out short).
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View style={s.card}>
      <View style={s.art} pointerEvents="none">
        <Image source={art} style={s.artImg} resizeMode="contain" />
      </View>


      <View style={s.balance} onLayout={e => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        <Svg style={StyleSheet.absoluteFill} width={box.w} height={box.h}>
          <Defs>
            <LinearGradient id="bookHeroBg" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FEC80A" />
              <Stop offset="1" stopColor="#FD9F05" />
            </LinearGradient>
          </Defs>
          <Rect width={box.w} height={box.h} rx={18} ry={18} fill="url(#bookHeroBg)" />
          <Circle cx={box.w * 0.88} cy={box.h * 0.18} r={44} stroke="#FFD43B" strokeOpacity={0.55} strokeWidth={14} fill="none" />
        </Svg>
        <View style={s.labelRow}>
          <Icon name={icon} size={15} color={DARK} />
          <Text style={s.label} numberOfLines={1}>
            {label}
          </Text>
        </View>
        <Text style={s.amount} numberOfLines={1} adjustsFontSizeToFit>
          {balance}
        </Text>
        <View style={s.stats}>
          <View style={s.stat}>
            <Text style={[s.statLabel, { color: colors.cashIn }]} numberOfLines={1} adjustsFontSizeToFit>
              {inLabel}
            </Text>
            <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>
              {inValue}
            </Text>
          </View>
          <View style={[s.stat, { marginLeft: 6 }]}>
            <Text style={[s.statLabel, { color: colors.cashOut }]} numberOfLines={1} adjustsFontSizeToFit>
              {outLabel}
            </Text>
            <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>
              {outValue}
            </Text>
          </View>
        </View>
        {note ? (
          <Text style={s.note} numberOfLines={1}>
            {note}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const DARK = '#12324F'; // navy, as the boy's hair

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FCF5E7', // same cream as the picture
    borderWidth: 1.5,
    borderColor: colors.yellow,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 12,
    overflow: 'hidden',
    ...shadow,
  },
  // A box with a real size, the picture fills it (contain keeps its shape). An Image placed only by
  // top / bottom got no height on Android when the page first opened.
  art: { position: 'absolute', right: 6, bottom: 6, width: '30%', height: '78%' },
  artImg: { width: '100%', height: '100%' },
  balance: { width: '66%', borderRadius: 18, overflow: 'hidden', padding: 12, paddingBottom: 9 },
  labelRow: { flexDirection: 'row', alignItems: 'center' },
  label: { flexShrink: 1, color: DARK, fontSize: 12, fontWeight: '800', marginLeft: 6 },
  amount: { color: DARK, fontSize: 25, fontWeight: '900', marginTop: 2, marginBottom: 7 },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, backgroundColor: '#FEF3C7', borderRadius: 10, paddingVertical: 6, paddingHorizontal: 7 },
  statLabel: { fontSize: 10.5, fontWeight: '800' },
  note: { color: DARK, fontSize: 11, fontWeight: '700', marginTop: 5, opacity: 0.8 },
  statValue: { color: DARK, fontSize: 13.5, fontWeight: '900', marginTop: 1 },
});
