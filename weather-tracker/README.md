# Weather Tracker for GNOME Shell 50

The widget and panel menu follow GNOME’s light or dark appearance.

In Preferences, enable **Show in top panel** and choose **Panel position** (Left, Center, or Right, the default). Click the panel item to open the widget and Preferences. Turning panel mode off restores the saved desktop position.

Drag the large weather icon or the widget background to move the widget. It remembers the monitor and position across sessions. If that monitor is disconnected, the widget uses the primary display until it returns. Right-click the widget and choose **Preferences** to edit locations, units, refresh interval, or background transparency.

Enter up to 12 comma-separated locations, for example `60601, San Juan:PR, Paris:FR, Tokyo:JP`. Use a five-digit US ZIP or a city with an optional two-letter country code. The first matching city is used. Check the displayed region when names overlap. [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) (GeoNames) handles city and ZIP searches. ZIP results must list the exact code. Weather uses the coordinates of the matching place, which can be shared by several ZIP codes.

The [National Weather Service](https://www.weather.gov/documentation/services-web-api) receives US and territory coordinates for station readings, forecasts and alerts. [Open-Meteo](https://open-meteo.com/) receives coordinates elsewhere and supplies missing US current conditions or forecast tabs independently. The source line identifies the selected reading and forecast. “Checked” is the last refresh attempt and “As of” is the observation or model time, both in your computer’s time zone.

In the location list, `~` marks the last valid humidity reading when the latest update lacks one. The value is kept until the location list is rebuilt.

Select a location row to update the large condition icon, alerts, and forecast. The selected location is remembered. **Hourly** shows up to 24 hours in the location’s time zone. **7 Day** lists up to seven local dates with daytime and nighttime temperatures. Both views show relative humidity and wind direction and speed. Daily humidity spans the available hourly forecasts for that local date, which may cover only part of the day. NWS daily wind matches the daytime conditions, or nighttime when only that period remains. A dash marks missing data. The percentage is the precipitation chance for the hour or the higher of the two daily periods.

Select an active alert to expand its details. A successful check with no active alerts leaves this area empty. **Alert check unavailable** means the check failed. Alerts refresh on selection, if uncached, and on each weather refresh. This widget does not send emergency notifications.

International locations show an explicit notice that alerts are unsupported. Open-Meteo supplies model estimates, daily highs and lows, peak daily wind speed with prevailing direction and maximum precipitation probability. The widget reuses a combined response for ten minutes and pauses requests after HTTP 429. The [free API](https://open-meteo.com/en/pricing) is for non-commercial use and quotas can be shared across a public IP. Weather data from [Open-Meteo](https://open-meteo.com/) is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with units converted and humidity ranges calculated locally.

## First install

From the repository root, run `./install.sh weather-tracker` to build and install or update this widget, or `./install.sh` for all three widgets. Sign out and back in, then enable new widgets in Extensions.

### Manual ZIP installation

Build the ZIP using the instructions below or use an existing package. Run this command from the directory containing the ZIP. If you already installed the ZIP, skip to the registration step.

```sh
gnome-extensions install ./weather-tracker@stxlogic.com.shell-extension.zip
```

To register it without signing out, press Alt+F2, type `lg`, press Enter and paste this line into Looking Glass's Evaluator. Press Enter, then Esc.

```js
const uuid = 'weather-tracker@stxlogic.com'; const manager = Main.extensionManager; const dir = Gio.File.new_for_path(global.userdatadir).resolve_relative_path('extensions/' + uuid); if (!manager.lookup(uuid) && global.settings.get_boolean('allow-extension-installation')) await manager.loadExtension(manager.createExtensionObject(uuid, dir, 2)); manager.enableExtension(uuid)
```

This uses GNOME 50's internal manager to register the local extension if needed and enable it. Check with `gnome-extensions info weather-tracker@stxlogic.com`. Once registered, use the Extensions app to toggle it.

## Preferences

| Setting | Default | How to change it |
| --- | --- | --- |
| Locations | Empty | Enter up to 12 US ZIP codes or cities (for example, `02108, London:GB`) and press Enter. |
| Units | Fahrenheit (°F, mph) | Choose Celsius (°C, km/h) to convert displayed readings immediately. |
| Refresh interval | 15 minutes | Choose 1–60 minutes or select **Refresh** on the widget for an immediate update. |
| Show in top panel | Off | Move the widget into a menu with the selected weather icon and temperature. Open the menu for Preferences. Turn this off to restore the desktop position. |
| Background transparency | 50% | Choose 0% for fully opaque or 100% for a clear background. |

## Troubleshooting

- **Extension does not exist** — Complete the Looking Glass step above so the running Shell discovers the installed files.
- **Unavailable** — Check the location and network connection, then select **Refresh**. The widget tries up to three nearby stations for a temperature recorded within the last three hours.
- **Forecast:** in Conditions identifies an hourly forecast used when nearby stations provide neither a description nor a recognized weather icon code.
- **Missing readings** — A dash means the station did not report that measurement.

## Remove

```sh
gnome-extensions disable weather-tracker@stxlogic.com
gnome-extensions uninstall weather-tracker@stxlogic.com
```

## Build from source

Run these commands in the `weather-tracker` directory to validate the settings schema and rebuild the ZIP.

```sh
node test-weather.mjs
glib-compile-schemas --strict --dry-run schemas
gnome-extensions pack --force --extra-source=LICENSE .
```

To install the rebuilt ZIP, run `gnome-extensions install --force ./weather-tracker@stxlogic.com.shell-extension.zip`, then sign out and back in.

## License

Weather Tracker is licensed under the [GNU General Public License](LICENSE), version 2 or any later version at your option (`GPL-2.0-or-later`).
