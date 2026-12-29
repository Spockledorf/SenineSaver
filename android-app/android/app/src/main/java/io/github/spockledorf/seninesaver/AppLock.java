package io.github.spockledorf.seninesaver;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager.Authenticators;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

/**
 * Covers the app until the phone's owner unlocks it with a fingerprint, a face, or the phone's own
 * PIN, pattern or password. The page can't uncover itself: the cover is outside it, and the page is
 * hidden underneath. The choice is kept on this phone only.
 */
final class AppLock {

    private static final String ON = "on", MINUTES = "minutes";

    /* These last as long as the app's process, so a new start is always locked. */
    private static volatile boolean unlocked = false;
    private static long leftAt = 0;

    private final MainActivity activity;
    private final SharedPreferences prefs;
    private final BiometricPrompt prompt;
    private final OnBackPressedCallback back;
    private View cover;
    private boolean ask = false;               // ask as soon as the app is in front
    private Runnable onYes, onNo;              // who is waiting, when it isn't the cover

    AppLock(MainActivity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("lock", Context.MODE_PRIVATE);
        prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                unlocked = true;
                Runnable then = onYes;
                onYes = onNo = null;
                uncover();
                if (then != null) then.run();
            }

            @Override
            public void onAuthenticationError(int code, @NonNull CharSequence message) {
                Runnable then = onNo;
                onYes = onNo = null;
                boolean quiet = code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_CANCELED || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON;
                if (cover != null) ((TextView) cover.findViewById(R.id.lock_note)).setText(quiet ? "" : message);
                if (then != null) then.run();
            }
        });
        /* Back would otherwise reach the page underneath. */
        back = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() { activity.moveTaskToBack(true); }
        };
        activity.getOnBackPressedDispatcher().addCallback(activity, back);
        hidePreview();
        if (isLocked()) cover();
    }

    boolean isOn() { return prefs.getBoolean(ON, false); }
    int minutes() { return prefs.getInt(MINUTES, 1); }
    boolean isLocked() { return isOn() && !unlocked; }

    /** Whether the phone has a PIN, pattern or password. Android needs one before it takes a fingerprint. */
    boolean phoneHasLock() {
        return activity.getSystemService(KeyguardManager.class).isDeviceSecure();
    }

    void onStart() {
        if (!isOn()) return;
        /* Without a screen lock there is nothing to unlock with, and the budget would be out of reach.
           Removing the screen lock takes the PIN, so whoever did that could have opened the app. */
        if (!phoneHasLock()) {
            prefs.edit().putBoolean(ON, false).apply();
            uncover();
            hidePreview();
            Toast.makeText(activity, R.string.lock_gone, Toast.LENGTH_LONG).show();
            return;
        }
        if (unlocked && leftAt > 0 && SystemClock.elapsedRealtime() - leftAt >= minutes() * 60000L) unlocked = false;
        if (isLocked()) { cover(); ask = true; }
    }

    void onStop() { if (unlocked) leftAt = SystemClock.elapsedRealtime(); }

    void onFocus() { if (ask && isLocked()) { ask = false; prompt(R.string.lock_title); } }

    /** Turns the lock on or off, or changes how soon it asks again. Turning it on or off asks first. */
    void change(boolean on, int minutes, Runnable then) {
        Runnable save = () -> {
            prefs.edit().putBoolean(ON, on).putInt(MINUTES, minutes).commit();
            hidePreview();
            then.run();
        };
        if (on == isOn()) { save.run(); return; }
        onYes = save;
        onNo = then;
        prompt(on ? R.string.lock_turn_on : R.string.lock_turn_off);
    }

    private void prompt(int title) {
        /* This pair works on every Android version the app runs on. */
        prompt.authenticate(new BiometricPrompt.PromptInfo.Builder()
            .setTitle(activity.getString(title))
            .setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK | Authenticators.DEVICE_CREDENTIAL)
            .setConfirmationRequired(false)
            .build());
    }

    private void cover() {
        if (cover != null) return;
        cover = activity.getLayoutInflater().inflate(R.layout.lock, null);
        cover.findViewById(R.id.lock_open).setOnClickListener(v -> prompt(R.string.lock_title));
        activity.addContentView(cover, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        page(View.INVISIBLE);              // also out of reach of the keyboard and screen readers
        back.setEnabled(true);
        cover.findViewById(R.id.lock_open).requestFocus();
    }

    private void uncover() {
        ask = false;
        if (cover == null) return;
        ((ViewGroup) cover.getParent()).removeView(cover);
        cover = null;
        page(View.VISIBLE);
        back.setEnabled(false);
        activity.onUnlocked();
    }

    private void page(int visibility) {
        WebView web = activity.getBridge() == null ? null : activity.getBridge().getWebView();
        if (web == null) return;
        web.setVisibility(visibility);
        if (visibility == View.VISIBLE) web.requestFocus();
    }

    /** Keeps the budget out of the picture of the app in the list of recent apps. */
    private void hidePreview() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity.setRecentsScreenshotEnabled(!isOn());
        else if (isOn()) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
