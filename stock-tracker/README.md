# Stock Tracker for GNOME Shell 50

Drag the quote table to move the widget. It remembers the monitor and position across sessions. If that monitor is disconnected, the widget uses the primary display until it returns. Right-click the widget and choose **Preferences** to edit the watchlist, refresh interval, or background transparency.

The extension sends up to 12 distinct symbols directly to Yahoo Finance's unofficial chart endpoint without an account or API key. Quotes may be delayed or unavailable. “Checked” shows the last refresh attempt. Price, Day and Quote time reflect regular trading. After hours shows the percentage change from the regular close to the latest available post-market minute close, or — when no matching data is available.

## First install

Open a terminal in the `stock-tracker` directory and run the following command. If you already installed the ZIP, skip to the registration step.

```sh
gnome-extensions install ./stock-tracker@local.shell-extension.zip
```

To register it without signing out, press Alt+F2, type `lg`, press Enter and paste this line into Looking Glass's Evaluator. Press Enter, then Esc.

```js
const uuid = 'stock-tracker@local'; const manager = Main.extensionManager; const dir = Gio.File.new_for_path(global.userdatadir).resolve_relative_path('extensions/' + uuid); if (!manager.lookup(uuid) && global.settings.get_boolean('allow-extension-installation')) await manager.loadExtension(manager.createExtensionObject(uuid, dir, 2)); manager.enableExtension(uuid)
```

This uses GNOME 50's internal manager to register the local extension if needed and enable it. Check with `gnome-extensions info stock-tracker@local`. Once registered, use the Extensions app to toggle it.

## Restart the installed widget

Run `./reload.sh` from this directory to disable and re-enable Stock Tracker and check that it becomes active. This keeps your preferences. It does not install source changes. GNOME Shell caches JavaScript, so sign out and back in after installing new code.

## Preferences

| Setting | Default | How to change it |
| --- | --- | --- |
| Watchlist | `AAPL, TSLA, NVDA` | Enter up to 12 comma-separated symbols and press Enter. |
| Refresh interval | 5 minutes | Choose 1–60 minutes or select **Refresh now** on the widget for an immediate update. |
| Background transparency | 50% | Choose 0% for solid black or 100% for a clear background. |

## Troubleshooting

- **Extension does not exist** — Complete the Looking Glass step above so the running Shell discovers the installed files.
- **Unavailable** — Check the symbol spelling and network connection, then select **Refresh now**. Yahoo may temporarily limit requests.
- **Older quote time** — Check the timestamp beside the price. When the market is closed, the latest trade can be from a previous day.

## Remove

```sh
gnome-extensions disable stock-tracker@local
gnome-extensions uninstall stock-tracker@local
```

## Build from source

Run these commands in the `stock-tracker` directory to validate the settings schema and rebuild the ZIP.

```sh
glib-compile-schemas --strict --dry-run schemas
gnome-extensions pack --force .
```
