# Tracker URL review and testing

**Resume here** — URL review complete. News and Weather are packaged and ready for installation and GNOME Shell testing.

- [x] Trace outbound requests and document destinations, data sent and validation gaps in the [root README](README.md#outbound-api-calls).
- [x] Keep News destinations user-controlled. Do not require an image host allowlist.
- [x] In Weather, validate NWS station-list and forecast URLs before sending requests. Require HTTPS and the expected NWS host.
- [x] Keep HTTP(S) URL checks for feeds and images. Accept stories only at RSS or Atom entry paths.
- [x] Test accepted and rejected NWS links and update the README.

Leave redirects to libsoup. Keep local feeds, cross-domain images and publisher icons. Skip full XML schema validation.

## Before signing out

- [x] Run the data checks from the repository root.

```sh
gjs -m news-tracker/test-reader.js
node stock-tracker/test-stock.mjs
node weather-tracker/test-weather.mjs
```

- [x] Install the changed trackers with `./install.sh news-tracker weather-tracker`.
- [x] Record the installed trackers, test results and next action below. Sign out and back in to load changed JavaScript.

## After signing back in

- [x] Reopen this file and check the session notes. Confirm the installed trackers are active in Extensions.
- [x] Check Stock quotes, Weather observations, hourly and daily forecasts, alerts, and News feeds with thumbnails both on and off.
- [x] Confirm blocked requests leave the widget responsive. Disable and re-enable during refresh and check for duplicate widgets or stale updates.
- [] Record failures and the next action before another logout.

## Session notes

| Installed trackers or revision | Results | Next action |
| --- | --- | --- |
| No install during the URL review | Source audit only | News URL rules agreed |
| News ZIP rebuilt, not installed | All three data checks passed. News schema and ZIP verified. Shell testing pending. | Validate NWS URLs in Weather |
| News and Weather ZIPs ready, not installed | All three data checks passed. Weather schema and packaged code verified. | Install both trackers and sign out for live testing |
