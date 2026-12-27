package io.github.spockledorf.seninesaver;

import android.content.Context;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/** Tells the page the colors picked in the phone's own settings (Wallpaper and style). */
@CapacitorPlugin(name = "Look")
public class LookPlugin extends Plugin {

    /** Returns shades like {accent1_600: "#136C41"}, or an empty object before Android 12, which has no palette. */
    @PluginMethod
    public void palette(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            add(ret, "accent1_100", android.R.color.system_accent1_100);
            add(ret, "accent1_200", android.R.color.system_accent1_200);
            add(ret, "accent1_300", android.R.color.system_accent1_300);
            add(ret, "accent1_500", android.R.color.system_accent1_500);
            add(ret, "accent1_600", android.R.color.system_accent1_600);
            add(ret, "accent1_700", android.R.color.system_accent1_700);
            add(ret, "accent3_200", android.R.color.system_accent3_200);
            add(ret, "accent3_600", android.R.color.system_accent3_600);
            add(ret, "neutral1_10", android.R.color.system_neutral1_10);
            add(ret, "neutral1_50", android.R.color.system_neutral1_50);
            add(ret, "neutral1_100", android.R.color.system_neutral1_100);
            add(ret, "neutral1_800", android.R.color.system_neutral1_800);
            add(ret, "neutral1_900", android.R.color.system_neutral1_900);
            add(ret, "neutral2_200", android.R.color.system_neutral2_200);
            add(ret, "neutral2_300", android.R.color.system_neutral2_300);
            add(ret, "neutral2_400", android.R.color.system_neutral2_400);
            add(ret, "neutral2_500", android.R.color.system_neutral2_500);
            add(ret, "neutral2_700", android.R.color.system_neutral2_700);
        }
        call.resolve(ret);
    }

    private void add(JSObject to, String name, int color) {
        Context context = getActivity();
        to.put(name, String.format(Locale.ROOT, "#%06X", 0xFFFFFF & context.getColor(color)));
    }
}
