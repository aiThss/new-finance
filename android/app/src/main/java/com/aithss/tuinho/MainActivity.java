package com.aithss.tuinho;

import android.content.res.Configuration;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String BACKGROUND = "windowBackground";
    private int background = 0xff0b0f0e;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WindowAppearancePlugin.class);
        registerPlugin(SecureAiPlugin.class);
        registerPlugin(ApkUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        background = getPreferences(MODE_PRIVATE).getInt(BACKGROUND, background);
        paint();
    }

    /** Vùng thanh hệ thống nằm ngoài WebView, nên nền cửa sổ phải theo theme người dùng chọn trong app. */
    void setWindowBackground(int color) {
        background = color;
        getPreferences(MODE_PRIVATE).edit().putInt(BACKGROUND, color).apply();
        paint();
    }

    private void paint() {
        getWindow().getDecorView().setBackgroundColor(background);
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        paint();
    }
}
