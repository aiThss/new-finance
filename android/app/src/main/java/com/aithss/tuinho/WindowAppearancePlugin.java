package com.aithss.tuinho;

import android.graphics.Color;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "WindowAppearance")
public class WindowAppearancePlugin extends Plugin {
    @PluginMethod
    public void setBackground(PluginCall call) {
        String color = call.getString("color", "");
        if (!color.matches("#[0-9a-fA-F]{6}")) {
            call.reject("Màu không hợp lệ.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).setWindowBackground(Color.parseColor(color));
            call.resolve();
        });
    }
}
