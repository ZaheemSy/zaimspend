import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { DIRHAM, formatMoney, formatPlain } from '../utils/money';

/** Must match the Kotlin class name android/.../ZaimWidget.kt */
export const WIDGET_NAME = 'ZaimWidget';

export interface ZaimWidgetData {
  walletName: string;
  currency: string;
  balance: number;
  spentToday: number;
}

const QUICK_AMOUNTS = [10, 50, 100];

const GREEN = '#FC4C02';
const GREEN_2 = '#FF6A2B';
const MINT = '#FFE1D1';
const WHITE = '#FFFFFF';

export function ZaimWidget({ data, width }: { data: ZaimWidgetData; width?: number }) {
  const compact = (width ?? 320) < 230;

  const quickButtons = compact
    ? []
    : QUICK_AMOUNTS.map(a => (
        <FlexWidget
          key={`q${a}`}
          clickAction="OPEN_URI"
          clickActionData={{ uri: `zaimspend://quick-add?amount=${a}` }}
          style={{
            height: 42,
            width: 50,
            marginLeft: 8,
            backgroundColor: GREEN_2,
            borderRadius: 12,
            justifyContent: 'center',
            alignItems: 'center',
          }}>
          <TextWidget text={String(a)} style={{ fontSize: 14, color: WHITE, fontWeight: 'bold' }} />
        </FlexWidget>
      ));

  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: GREEN,
        borderRadius: 22,
        padding: 14,
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}>
      <FlexWidget
        style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text={compact ? data.walletName : `Spendox  ·  ${data.walletName}`} style={{ fontSize: 12, color: MINT }} />
      </FlexWidget>

      <FlexWidget style={{ flexDirection: 'column' }}>
        <Amount minor={data.balance} currency={data.currency} size={compact ? 20 : 26} color={WHITE} bold />
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TextWidget text="balance  ·  out today " style={{ fontSize: 12, color: MINT }} />
          <Amount minor={data.spentToday} currency={data.currency} size={12} color={MINT} />
        </FlexWidget>
      </FlexWidget>

      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'zaimspend://quick-add' }}
          style={{
            flex: 1,
            height: 42,
            backgroundColor: WHITE,
            borderRadius: 12,
            justifyContent: 'center',
            alignItems: 'center',
          }}>
          <TextWidget text="+ Add entry" style={{ fontSize: 14, color: GREEN, fontWeight: 'bold' }} />
        </FlexWidget>
        {quickButtons}
      </FlexWidget>
    </FlexWidget>
  );
}

/** An amount with the currency sign; for AED the Dirham sign is drawn with the app's own `Dirham` font (assets/fonts). */
function Amount({ minor, currency, size, color, bold }: { minor: number; currency: string; size: number; color: `#${string}`; bold?: boolean }) {
  const weight = bold ? ('bold' as const) : ('normal' as const);
  if (currency !== 'AED') {
    return <TextWidget text={formatMoney(minor, currency)} style={{ fontSize: size, color, fontWeight: weight }} />;
  }
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
      <TextWidget text={DIRHAM} style={{ fontSize: size, color, fontFamily: bold ? 'Dirham_bold' : 'Dirham' }} />
      <TextWidget text={` ${formatPlain(minor)}`} style={{ fontSize: size, color, fontWeight: weight }} />
    </FlexWidget>
  );
}
