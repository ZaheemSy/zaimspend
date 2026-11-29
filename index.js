/**
 * ZaimSpend entry point.
 *  - "ZaimSpend" : main app (MainActivity)
 *  - "QuickAdd"  : small popup opened from the home-screen widget (QuickAddActivity)
 *  - widget task handler: renders the home-screen widget, even when the app is closed
 */
import { AppRegistry } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import App from './src/App';
import QuickAddApp from './src/quickadd/QuickAddApp';
import { widgetTaskHandler } from './src/widget/widgetTaskHandler';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('QuickAdd', () => QuickAddApp);
registerWidgetTaskHandler(widgetTaskHandler);
