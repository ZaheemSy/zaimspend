import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { ZaimWidget } from './ZaimWidget';
import { loadWidgetData } from './widgetData';

/**
 * Runs headless (app may be closed) when Android asks for the widget.
 * Taps are handled with OPEN_URI deep links, so nothing to do on WIDGET_CLICK.
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      const data = await loadWidgetData();
      props.renderWidget(<ZaimWidget data={data} width={props.widgetInfo.width} />);
      break;
    }
    default:
      break;
  }
}
