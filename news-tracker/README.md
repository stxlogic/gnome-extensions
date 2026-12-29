# News Tracker for GNOME Shell 50

Click a headline to open it in your default browser. Drag the News heading to move the widget. It remembers the last monitor and position and falls back to the primary display while the saved monitor is disconnected.

## Install and enable

Requires Python 3. Thumbnails also need Pillow (Ubuntu package `python3-pil`). From this directory run

```sh
gnome-extensions install ./news-tracker@local.shell-extension.zip
```

Sign out and back in to register the extension, then run

```sh
gnome-extensions enable news-tracker@local
gnome-extensions info news-tracker@local
```

## Preferences

Choose **Show in top panel** to replace the desktop widget with a newspaper icon. Click it for headlines, refresh and **Preferences**. Turn the switch off to restore the saved desktop position. Changes apply immediately.

On the desktop, right-click the heading and choose **Preferences**. Enter up to five space-separated HTTP or HTTPS RSS or Atom feed URLs and press Enter. Clear the field to stop requests. The default is BBC World News. The widget contacts each configured publisher directly on startup and every 15 minutes. Choose an interval from 1 to 60 minutes or click **Refresh now**. The desktop widget and panel menu share the same background transparency. It defaults to 50% and ranges from solid black at 0% to fully clear at 100%.

Scroll the article list with the mouse wheel, touchpad or scrollbar. By default six rows are visible and up to 50 articles appear newest first. Adjust the visible rows (1–10) and maximum articles (1–50) in Preferences. Turn off **Newest first** to alternate between feeds. Duplicate links and repeated IDs within each feed are skipped.

Hover for the summary and publication time when available. Opening an article dims its headline. The last 1,000 opened IDs are stored as hashes in local settings. **Clear read history** erases them. Turning tracking off hides read status and pauses recording.

Publication ages, summaries and thumbnails can be switched off independently. Visible thumbnails are requested directly from image hosts listed in the feeds and cached under `$XDG_CACHE_HOME/news-tracker` (normally `~/.cache/news-tracker`). The cache keeps up to 100 images for a week.

If some feeds fail, the available ones still appear. If all fail, the last successful results remain until you change the feed list or restart.

## Troubleshooting

If the extension is missing, sign out and back in and check the Shell version. For failed updates, check that Python 3 is installed and the URLs return XML feeds with article links. Responses over 2 MB are skipped.

Run `./reload.sh` to disable and re-enable the installed widget and verify activation. This keeps preferences. It neither installs edits nor clears the Shell JavaScript cache.

## Rebuild and update

```sh
glib-compile-schemas --strict --dry-run schemas
gnome-extensions pack --force --extra-source=reader.py --extra-source=news-symbolic.svg .
gnome-extensions install --force ./news-tracker@local.shell-extension.zip
```

Sign out and back in after installing changed code.

## Remove

```sh
gnome-extensions disable news-tracker@local
gnome-extensions uninstall news-tracker@local
```
