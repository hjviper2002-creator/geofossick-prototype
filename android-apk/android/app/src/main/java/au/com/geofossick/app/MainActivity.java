package au.com.geofossick.app;

import android.os.Bundle;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // window.OAOAndroid.keepScreenOn(true|false): FLAG_KEEP_SCREEN_ON while navigating / driving (registered before the WebView loads).
        registerPlugin(KeepAwakePlugin.class);
        super.onCreate(savedInstanceState);
        // App-coloured system bars (values/colors.xml gfBar) with light icons; edge-to-edge margins come from capacitor.config.json.
        final int bar = ContextCompat.getColor(this, R.color.gfBar);
        getWindow().setStatusBarColor(bar);
        getWindow().setNavigationBarColor(bar);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setAppearanceLightStatusBars(false);
        c.setAppearanceLightNavigationBars(false);
    }
}
