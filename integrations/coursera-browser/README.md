# ME. Coursera browser companion (Windows, experimental)

This optional Chromium Manifest V3 extension estimates **active study time**, not actual playback, grades, or Coursera completion. It uses browser-provided tab URL/focus and idle state, not page content, cookies, login, transcripts or undocumented Coursera APIs. No network service is opened. Native messaging writes per-event DPAPI-sealed records; ME. imports them into the encrypted database. Multiple overlapping browser events are conservatively rejected.

## Development installation

1. Build the desktop application on Windows. Use the resulting ME. executable (not a script or shortcut).
2. In Chrome visit `chrome://extensions` or in Edge visit `edge://extensions`. Enable Developer mode, choose Load unpacked and select this directory. Copy the displayed extension ID.
3. In PowerShell, from this directory run:
   ```powershell
   .\install-native-host.ps1 -ExtensionId <extension-id> -Executable <full-path-to-me-desktop.exe> -Browser Chrome
   ```
   For Edge use `-Browser Edge`. If the IDs differ, register and validate one browser at a time; the manifest uses a single explicit allowed origin.
4. Open ME. and add an active individual Coursera course. Click the extension icon and enable Estimate study time. Study on an eligible lesson page in the focused browser. After the next synchronization, ME. should show estimated minutes.
5. To stop, turn off the extension switch or uninstall the extension. Registry entries can be removed from the corresponding browser's HKCU NativeMessagingHosts key. Activity already recorded remains local.

This is an unpacked development build, not a signed store release. Native host packaging, installed-build compatibility, custom debug vault isolation, exact path matching and live playback/idle accuracy require Windows end-to-end validation. The extension stops crediting long periods without mouse/keyboard input, so it may undercount passive lectures. It cannot track phones, other browsers, or confirm attendance; a manual total remains available.
