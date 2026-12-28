# Weather Tracker for GNOME Shell 50

Drag the weather table to move the widget. It remembers the monitor and position across sessions. If that monitor is disconnected, the widget uses the primary display until it returns. Right-click the widget and choose **Preferences** to edit ZIP codes, units, refresh interval, or background transparency.

The extension sends up to 12 distinct US ZIP codes to [Zippopotam.us](https://docs.zippopotam.us/) for approximate coordinates, then uses those coordinates to find nearby [National Weather Service](https://www.weather.gov/documentation/services-web-api) stations. “Checked” shows the last refresh attempt. “Observed” shows when the station recorded the weather. Both use your computer’s local time.

## First install

Open a terminal in the `weather-tracker` directory and run the following command. If you already installed the ZIP, skip to the registration step.

```sh
gnome-extensions install ./weather-tracker@local.shell-extension.zip
```

To register it without signing out, press Alt+F2, type `lg`, press Enter and paste this line into Looking Glass's Evaluator. Press Enter, then Esc.

```js
const uuid = 'weather-tracker@local'; const manager = Main.extensionManager; const dir = Gio.File.new_for_path(global.userdatadir).resolve_relative_path('extensions/' + uuid); if (!manager.lookup(uuid) && global.settings.get_boolean('allow-extension-installation')) await manager.loadExtension(manager.createExtensionObject(uuid, dir, 2)); manager.enableExtension(uuid)
```

This uses GNOME 50's internal manager to register the local extension if needed and enable it. Check with `gnome-extensions info weather-tracker@local`. Once registered, use the Extensions app to toggle it.

## Restart the installed widget

Run `./reload.sh` from this directory to disable and re-enable Weather Tracker and check that it becomes active. This keeps your preferences. It does not install source changes. GNOME Shell caches JavaScript, so sign out and back in after installing new code.

## Preferences

| Setting | Default | How to change it |
| --- | --- | --- |
| ZIP codes | Empty | Enter up to 12 comma-separated five-digit US ZIP codes (for example, `02108, 75201`) and press Enter. |
| Units | Fahrenheit (°F, mph) | Choose Celsius (°C, km/h) to convert displayed readings immediately. |
| Refresh interval | 15 minutes | Choose 1–60 minutes or select **Refresh now** on the widget for an immediate update. |
| Background transparency | 50% | Choose 0% for solid black or 100% for a clear background. |

## Troubleshooting

- **Extension does not exist** — Complete the Looking Glass step above so the running Shell discovers the installed files.
- **Invalid ZIP** — Enter five digits, including any leading zeros.
- **Unavailable** — Check the ZIP code and network connection, then select **Refresh now**. The widget tries up to three nearby stations for a temperature recorded within the last three hours.
- **Missing readings** — A dash means the station did not report that measurement.

## Remove

```sh
gnome-extensions disable weather-tracker@local
gnome-extensions uninstall weather-tracker@local
```

## Build from source

Run these commands in the `weather-tracker` directory to validate the settings schema and rebuild the ZIP.

```sh
glib-compile-schemas --strict --dry-run schemas
gnome-extensions pack --force .
```

To install the rebuilt ZIP, run `gnome-extensions install --force ./weather-tracker@local.shell-extension.zip`, then sign out and back in.
