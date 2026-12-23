Titan Launcher, portable
========================

This is Titan Launcher without an installer. Unzip this folder anywhere you
can write to (a USB stick, D:\Games\Titan) and run titan-desktop.exe.

The empty file named "portable" next to titan-desktop.exe turns on portable
mode. In portable mode the launcher keeps everything in the "data" folder
next to the exe: settings, logs, your sign-in and the browser cache. It
writes nothing to AppData or the registry, adds no Start menu entry and has
no uninstaller. To remove it, close it and delete this folder. Your TF2
custom content still goes into TF2's own folder.

- Sign-in opens your browser and comes back to the launcher on this PC. The
  saved session can only be read by your Windows account on this PC.
- titan-desktop:// links from titan.tf open the launcher only if you turn
  them on in Settings. Windows notifications work the same way. These two are
  the only things written to the registry, and turning them off removes them
  again.
- The launcher updates itself in this folder and keeps your data.
- It needs Microsoft Edge WebView2, which Windows 10 and 11 normally have.

Installer and other downloads: https://titan.tf/downloads
