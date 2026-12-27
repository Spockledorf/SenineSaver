package io.github.spockledorf.seninesaver;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Receives the app icon shortcuts (res/xml/shortcuts.xml) and opens the app. It isn't exported,
 * so other apps can't use it.
 */
public class ShortcutActivity extends Activity {

    static final String SNAP = "io.github.spockledorf.seninesaver.SNAP_RECEIPT";
    static final String ADD = "io.github.spockledorf.seninesaver.ADD_PURCHASE";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String action = getIntent().getAction();
        if (SNAP.equals(action)) ShortcutPlugin.set("snap");
        else if (ADD.equals(action)) ShortcutPlugin.set("add");
        startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
    }
}
