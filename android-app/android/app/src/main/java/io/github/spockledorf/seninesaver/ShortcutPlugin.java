package io.github.spockledorf.seninesaver;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Passes "Snap a receipt" and "Add purchase" from the app icon's long-press menu to the page.
 * A tap waits here until the page takes it.
 */
@CapacitorPlugin(name = "Shortcut")
public class ShortcutPlugin extends Plugin {

    private static String action = null;

    static synchronized void set(String newAction) {
        action = newAction;
    }

    private static synchronized JSObject takePending() {
        JSObject ret = new JSObject();
        if (action != null) ret.put("action", action);
        action = null;
        return ret;
    }

    private static synchronized boolean isPending() {
        return action != null;
    }

    /** Returns {action: "snap" or "add"} once, or an empty object. It waits while the app is locked. */
    @PluginMethod
    public void take(PluginCall call) {
        AppLock lock = ((MainActivity) getActivity()).lock();
        call.resolve(lock == null || lock.isLocked() ? new JSObject() : takePending());
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        tell();
    }

    void tell() {
        if (isPending()) notifyListeners("shortcut", new JSObject());
    }
}
