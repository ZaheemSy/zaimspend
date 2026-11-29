import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { formatMoney } from '../utils/money';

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
        <TextWidget text={compact ? data.walletName : `ZaimSpend  ·  ${data.walletName}`} style={{ fontSize: 12, color: MINT }} />
      </FlexWidget>

      <FlexWidget style={{ flexDirection: 'column' }}>
        <TextWidget
          text={formatMoney(data.balance, data.currency)}
          style={{ fontSize: compact ? 20 : 26, color: WHITE, fontWeight: 'bold' }}
        />
        <TextWidget
          text={`balance  ·  out today ${formatMoney(data.spentToday, data.currency)}`}
          style={{ fontSize: 12, color: MINT }}
        />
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
