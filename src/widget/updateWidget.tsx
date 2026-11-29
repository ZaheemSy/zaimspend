import React from 'react';
import { Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { WIDGET_NAME, ZaimWidget } from './ZaimWidget';
import { loadWidgetData } from './widgetData';

/** Re-render every ZaimSpend widget on the home screen with fresh numbers. */
export async function updateWidget(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const data = await loadWidgetData();
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: info => <ZaimWidget data={data} width={info.width} />,
    widgetNotFound: () => {
      // No widget placed yet — nothing to do.
    },
  });
}
