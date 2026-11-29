package com.zaimspend

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

/**
 * Translucent popup shown over the home screen when the widget is tapped.
 * Opened by deep link zaimspend://quick-add?amount=50 and renders the "QuickAdd" JS component.
 */
class QuickAddActivity : ReactActivity() {

  override fun getMainComponentName(): String = "QuickAdd"

  override fun onCreate(savedInstanceState: Bundle?) {
    // null: don't restore old fragment state (recommended by react-native-screens)
    super.onCreate(null)
  }

  override fun createReactActivityDelegate(): ReactActivityDelegate {
    val activity = this
    return object : DefaultReactActivityDelegate(activity, mainComponentName, fabricEnabled) {
      override fun getLaunchOptions(): Bundle {
        val b = Bundle()
        activity.intent?.data?.getQueryParameter("amount")?.let { b.putString("amount", it) }
        return b
      }
    }
  }
}
