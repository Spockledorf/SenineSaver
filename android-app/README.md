# Senine Saver for Android

A Capacitor wrapper around the app in the folder above. It adds what a web page can't do:

- photographs receipts and reads them on the phone (Google ML Kit's on-device text reader),
- sets reminders with Android alarms, which survive a restart,
- adds **Snap a receipt** and **Add purchase** to the app icon's long-press menu,
- keeps the GitHub token and sync key in the Android Keystore (`SecretsPlugin.java`),
- can ask for a fingerprint, face or the phone's PIN before showing anything (`AppLock.java`).

ML Kit normally sends usage statistics to Google. The part that sends them is removed in `AndroidManifest.xml`.

The commands below are for PowerShell. They use `npm.cmd` because PowerShell blocks `npm`.

## Before the first build

You need Node.js 24 or newer, Git, and Android Studio with its SDK. Check Node:

```powershell
node --version
```

Get the project. These steps keep it in a `Projects` folder in your user folder (`$HOME`); any folder works if you
change it everywhere below.

```powershell
mkdir -Force $HOME\Projects
```

```powershell
cd $HOME\Projects
```

```powershell
git clone https://github.com/Spockledorf/SenineSaver.git
```

### Make the signing key (once)

Android only installs updates signed with the same key as the first install. The key stays outside the project.

```powershell
mkdir $HOME\Projects\SenineSaver-signing
```

This asks for a password, then a name and some details you can leave blank. Type `yes` at the end.

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -keystore $HOME\Projects\SenineSaver-signing\seninesaver.jks -alias seninesaver -keyalg RSA -keysize 4096 -validity 10000
```

Make the settings file. Notepad offers to create it; choose **Yes**.

```powershell
notepad $HOME\Projects\SenineSaver-signing\keystore.properties
```

Paste this with your password in both places, and save. Leave the `storeFile` line as it is:

```properties
storeFile=../../../../SenineSaver-signing/seninesaver.jks
storePassword=YOUR_PASSWORD
keyAlias=seninesaver
keyPassword=YOUR_PASSWORD
```

If the password contains a backslash, type it twice (`\\`).

**Back up the `SenineSaver-signing` folder.** Without it, the only way to update is to uninstall the app, which
erases its data and receipt photos.

## Build

Run these in one PowerShell window. The first two last until you close it.

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
```

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
```

```powershell
cd $HOME\Projects\SenineSaver\android-app
```

The first time only:

```powershell
npm.cmd install
```

Copy the app's files into the Android project:

```powershell
npm.cmd run sync
```

```powershell
cd android
```

```powershell
.\gradlew.bat assembleRelease
```

The APK is `android-app\android\app\build\outputs\apk\release\app-release.apk`. If it's named
`app-release-unsigned.apk`, the build didn't find `keystore.properties`, and Android won't install it.

If the build says an SDK package or license is missing, open Android Studio, go to **Settings > Languages &
Frameworks > Android SDK**, install **Android API 37**, and build again.

## Install

Turn on USB debugging on the phone, plug it in, and allow the computer when the phone asks. From the same window:

```powershell
& "$env:ANDROID_HOME\platform-tools\adb.exe" install -r app\build\outputs\apk\release\app-release.apk
```

When the app asks, allow notifications. Without that, reminders can't show.

## Update

1. Get the changes with `git pull` in `$HOME\Projects\SenineSaver`.
2. Raise `versionCode` (and `versionName`) in `android\app\build.gradle`.
3. Follow **Build** and **Install** again. Run `npm.cmd install` if `package.json` changed. Installing over the old version keeps your data.
