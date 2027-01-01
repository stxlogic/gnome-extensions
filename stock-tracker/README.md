# Stock Tracker for GNOME Shell 50

The widget and panel menu follow GNOME’s light or dark appearance.

In Preferences, enable **Show in top panel** and choose **Panel position** (Left, Center, or Right, the default). Hover over the bar chart for “Stock Tracker”. Click the icon to open the widget and Preferences. Turning panel mode off restores the saved desktop position.

Drag the quote table to move the widget. It remembers the monitor and position across sessions. If that monitor is disconnected, the widget uses the primary display until it returns. Right-click the widget and choose **Preferences** to edit the watchlist, refresh interval, or background transparency.

The extension sends up to 12 distinct symbols directly to Yahoo Finance's unofficial chart endpoint without an account or API key. Quotes may be delayed or unavailable. “Checked” shows the last refresh attempt. Price, Day and Quote time reflect regular trading. Extended hours compares the latest pre-market minute with the previous trading day’s close or the latest post-market minute with that day’s close. It shows — when no matching data is available. If a refresh omits recent minutes, the tracker keeps the latest one seen for that symbol and session. A failed request can retain it until the scheduled end of the extended session.

## First install

From the repository root, run `./install.sh stock-tracker` to build and install or update this widget, or `./install.sh` for all three widgets. Sign out and back in, then enable new widgets in Extensions.

### Manual ZIP installation

Build the ZIP using the instructions below or use an existing package. Run this command from the directory containing the ZIP. If you already installed the ZIP, skip to the registration step.

```sh
gnome-extensions install ./stock-tracker@stxlogic.com.shell-extension.zip
```

To register it without signing out, press Alt+F2, type `lg`, press Enter and paste this line into Looking Glass's Evaluator. Press Enter, then Esc.

```js
const uuid = 'stock-tracker@stxlogic.com'; const manager = Main.extensionManager; const dir = Gio.File.new_for_path(global.userdatadir).resolve_relative_path('extensions/' + uuid); if (!manager.lookup(uuid) && global.settings.get_boolean('allow-extension-installation')) await manager.loadExtension(manager.createExtensionObject(uuid, dir, 2)); manager.enableExtension(uuid)
```

This uses GNOME 50's internal manager to register the local extension if needed and enable it. Check with `gnome-extensions info stock-tracker@stxlogic.com`. Once registered, use the Extensions app to toggle it.

## Preferences

| Setting | Default | How to change it |
| --- | --- | --- |
| Watchlist | `AAPL, TSLA, NVDA` | Enter up to 12 comma-separated symbols and press Enter. |
| Refresh interval | 5 minutes | Choose 1–60 minutes or select **Refresh** on the widget for an immediate update. |
| Background transparency | 50% | Choose 0% for fully opaque or 100% for a clear background. |

## Troubleshooting

- **Extension does not exist** — Complete the Looking Glass step above so the running Shell discovers the installed files.
- **Unavailable** — Check the symbol spelling and network connection, then select **Refresh**. Yahoo may temporarily limit requests.
- **Older quote time** — Check the timestamp beside the price. When the market is closed, the latest trade can be from a previous day.

## Remove

```sh
gnome-extensions disable stock-tracker@stxlogic.com
gnome-extensions uninstall stock-tracker@stxlogic.com
```

## Build from source

Run these commands in the `stock-tracker` directory to validate the settings schema and rebuild the ZIP.

```sh
node test-stock.mjs
glib-compile-schemas --strict --dry-run schemas
gnome-extensions pack --force --extra-source=LICENSE --extra-source=stocks-symbolic.svg .
```

## License

Stock Tracker is licensed under the [GNU General Public License](LICENSE), version 2 or any later version at your option (`GPL-2.0-or-later`).
