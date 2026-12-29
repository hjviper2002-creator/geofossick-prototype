package au.com.geofossick.app;

import android.app.Activity;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Exposes window.OAOAndroid.keepScreenOn(boolean) to the bundled web app so turn-by-turn navigation and GPS
 * follow-me keep the screen on (WindowManager FLAG_KEEP_SCREEN_ON), released as soon as the web app asks.
 */
@CapacitorPlugin(name = "KeepAwake")
public class KeepAwakePlugin extends Plugin {
    public static final class Bridge {
        private final Activity activity;
        private volatile boolean on = false;
        Bridge(Activity activity) { this.activity = activity; }

        @JavascriptInterface
        public void keepScreenOn(final boolean keep) {
            on = keep;
            activity.runOnUiThread(() -> {
                if (keep) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public boolean isKeepingScreenOn() { return on; }
    }

    @Override
    public void load() {
        getBridge().getWebView().addJavascriptInterface(new Bridge(getActivity()), "OAOAndroid");
    }
}
