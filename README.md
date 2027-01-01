# GNOME Shell extensions

Three independent trackers for GNOME Shell 50. Each starts on the desktop and can move to the left, center, or right of the top panel. Choose a tracker for its settings, data sources, build instructions, and troubleshooting.

| Extension | What it shows |
| --- | --- |
| [Stock Tracker](stock-tracker/README.md) | Watchlist prices, daily changes, and extended-hours moves |
| [Weather Tracker](weather-tracker/README.md) | Current conditions, hourly and seven-day forecasts, and US alerts |
| [News Tracker](news-tracker/README.md) | RSS and Atom headlines with optional previews and thumbnails |

## Screenshots

| Stock Tracker | News Tracker |
| --- | --- |
| [![Watchlist with prices, daily changes and after-hours moves](screenshots/stocks.png)](screenshots/stocks.png) | [![Headlines with timestamps and article thumbnails](screenshots/news.png)](screenshots/news.png) |

**Weather Tracker**

[![Current conditions and an hourly forecast with precipitation, humidity and wind](screenshots/weather.png)](screenshots/weather.png)

## Outbound API calls

**News can automatically contact hosts named in feeds.** All three trackers use GET and leave redirects to libsoup. None checks each redirect destination against an approved host list. The fixed HTTPS addresses below identify initial requests only.

| Tracker | Initial destination | Data sent or URL source |
| --- | --- | --- |
| Stock | `https://query1.finance.yahoo.com/v8/finance/chart/{symbol}` | One watchlist symbol per request, with `interval=1m&range=1d&includePrePost=true` |
| Weather | `https://geocoding-api.open-meteo.com/v1/search` | ZIP code or place name, country code when available, and result limit |
| Weather | `https://api.open-meteo.com/v1/forecast` | Latitude, longitude, automatic time zone and requested weather fields |
| Weather | `https://api.weather.gov/points/{lat},{lon}` and `/alerts/active?point={lat},{lon}` | Coordinates for locations covered by the US National Weather Service (NWS) |
| Weather | URLs from the NWS points response | Accepts `observationStations`, `forecastHourly` and `forecast` only when they start with `https://api.weather.gov/` |
| Weather | `https://api.weather.gov/stations/{id}/observations/latest` | Station ID from the station list |
| News | Configured RSS or Atom URLs | Defaults to `https://feeds.bbci.co.uk/news/world/rss.xml` |
| News | Image URLs from feed entries | Visible stories can trigger image downloads, including a publisher’s `/favicon.ico` for Google News entries without images |

News accepts HTTP and HTTPS URLs with a host and a maximum length of 4,096 characters. It checks the final URL after connecting. These checks allow private network addresses and unrelated hosts. **Show thumbnails** is on by default. Turn it off in News preferences to prevent automatic image requests. Text previews come from the feed. Article links and the Open-Meteo attribution open in the browser only when clicked.

News checks XML structure (`rss/channel/item`, `RDF/item` or `feed/entry`) and requires a title and HTTP(S) article link. This is a format check, not full schema validation or proof of trust. The reader treats text as data, decodes supported raster images and never evaluates downloaded JavaScript. A feed can still cause automatic requests to other hosts, including local services, through thumbnails. Opening an article lets the browser run the site’s scripts under its own settings.

Update this table when changing requests in [Stock](stock-tracker/extension.js), [Weather](weather-tracker/extension.js) or the [News reader](news-tracker/reader.js), including [URLs extracted from feeds](news-tracker/feeds.js).

## Install or update

To install all three trackers directly from GitHub, run this as your regular user. It runs the latest installer from `main` and replaces existing copies of the trackers for your account.

```sh
curl -fsSL https://raw.githubusercontent.com/stxlogic/gnome-extensions/main/install.sh | bash
```

To install only Weather, pass its directory name after `bash -s --`. You can list multiple trackers separated by spaces.

```sh
curl -fsSL https://raw.githubusercontent.com/stxlogic/gnome-extensions/main/install.sh | bash -s -- weather-tracker
```

The GitHub installer uses Bash, curl, tar, gzip, `glib-compile-schemas` and `gnome-extensions`. It removes the temporary source files and ZIPs when it exits.

### From a local checkout

From the repository root, run the installer with the directory names you want. For example, to install Weather and News together, run

```sh
./install.sh weather-tracker news-tracker
```

Run `./install.sh` without arguments to install all three. The script uses `glib-compile-schemas` and `gnome-extensions` to validate settings, rebuild each ZIP, and replace the installed copy for your user.

Git ignores the generated ZIPs. You can rebuild them from source at any time.

Sign out and back in, then enable new trackers in **Extensions**. Right-click a desktop widget to open **Preferences**. Turn on **Show in top panel** to move it there. Turn it off to return to the saved desktop position.

## Contributing

See the [contribution guide](CONTRIBUTING.md) to report a bug, suggest a feature, test a tracker, or open your first pull request.

## Roadmap

- [ ] **Resizable desktop widgets** — Let users drag edges and corners to resize News, Weather, and Stock Tracker. Show resize cursors, enforce minimum dimensions, remember each widget’s size across sessions, and restore the default size by double-clicking a corner. Keep panel mode unchanged.

## Development

Each directory is self-contained. GNOME Shell runs `extension.js` and loads `stylesheet.css`. Preferences run in a separate process through `prefs.js`. Both read the same GSettings schema under `schemas/`.

Run the available data checks from the repository root with GJS and Node.js.

```sh
gjs -m news-tracker/test-reader.js
node stock-tracker/test-stock.mjs
node weather-tracker/test-weather.mjs
```

After installing changed code, sign out and back in to clear Shell’s JavaScript cache.

For UI changes, test desktop dragging, monitor reconnection, all three panel positions, keyboard focus, light and dark appearance, and both transparency extremes. Disable and re-enable the extension during a refresh to check for stale callbacks or duplicate widgets.

## License

Each extension uses GPL-2.0-or-later. See the LICENSE file in its directory. News Tracker’s bundled [sax-js](news-tracker/sax.js) retains the [Blue Oak Model License 1.0.0](https://blueoakcouncil.org/license/1.0.0).
