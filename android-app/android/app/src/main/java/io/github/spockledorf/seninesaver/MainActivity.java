package io.github.spockledorf.seninesaver;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {

    private AppLock lock;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ShortcutPlugin.class);
        registerPlugin(SecretsPlugin.class);
        registerPlugin(LookPlugin.class);
        registerPlugin(LockPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        lock = new AppLock(this);
    }

    @Override
    public void onStart() {
        super.onStart();
        lock.onStart();
    }

    @Override
    public void onStop() {
        super.onStop();
        lock.onStop();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && lock != null) lock.onFocus();
    }

    AppLock lock() { return lock; }

    /** Hands over an icon shortcut that was tapped while the app was locked. */
    void onUnlocked() {
        PluginHandle shortcut = getBridge() == null ? null : getBridge().getPlugin("Shortcut");
        if (shortcut != null) ((ShortcutPlugin) shortcut.getInstance()).tell();
    }
}
