package io.github.spockledorf.seninesaver;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets Settings show and change the app lock. The lock itself is in AppLock.java. */
@CapacitorPlugin(name = "Lock")
public class LockPlugin extends Plugin {

    /** Returns {available, on, minutes}. It isn't available until the phone has a screen lock. */
    @PluginMethod
    public void get(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(state()));
    }

    /** Takes {on, minutes} and returns what get() does. Nothing changes if the person cancels. */
    @PluginMethod
    public void set(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            AppLock lock = lock();
            boolean on = Boolean.TRUE.equals(call.getBoolean("on", lock.isOn()));
            int minutes = Math.max(0, Math.min(60, call.getInt("minutes", lock.minutes())));
            if (lock.isLocked() || (on && !lock.phoneHasLock())) { call.resolve(state()); return; }
            lock.change(on, minutes, () -> call.resolve(state()));
        });
    }

    private AppLock lock() { return ((MainActivity) getActivity()).lock(); }

    private JSObject state() {
        AppLock lock = lock();
        JSObject ret = new JSObject();
        ret.put("available", lock.phoneHasLock());
        ret.put("on", lock.isOn());
        ret.put("minutes", lock.minutes());
        return ret;
    }
}
