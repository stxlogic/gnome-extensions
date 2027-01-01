# News Tracker for GNOME Shell 50

In Preferences, enable **Show in top panel** and choose **Panel position** (Left, Center, or Right, the default). Click the panel item to open the widget and Preferences. Turning panel mode off restores the saved desktop position.

Click a headline to expand its summary and publication time below the title. Click again to collapse it or select another headline to switch stories. Choose **Open article** to read in your default browser. If the feed has no usable summary, clicking the headline shows **Unavailable** without a link. Other headlines open directly when summaries are disabled. Drag the News heading to move the widget. It remembers the last monitor and position and falls back to the primary display while the saved monitor is disconnected.

The widget and panel menu follow GNOME’s light or dark appearance.

## Install and enable

From the repository root, run `./install.sh news-tracker` to build and install or update News Tracker, or `./install.sh` for all three widgets. If you already have a ZIP, run this command from the directory containing it.

```sh
gnome-extensions install ./news-tracker@stxlogic.com.shell-extension.zip
```

Sign out and back in to register the extension, then run

```sh
gnome-extensions enable news-tracker@stxlogic.com
gnome-extensions info news-tracker@stxlogic.com
```

## Preferences

Choose **Show in top panel** to replace the desktop widget with a newspaper icon. Click it for headlines, refresh and **Preferences**. Turn the switch off to restore the saved desktop position. Changes apply immediately.

On the desktop, right-click the heading and choose **Preferences**. Enter up to five space-separated HTTP or HTTPS RSS or Atom feed URLs and press Enter. Clear the field to stop requests. The default is BBC World News. The widget contacts each configured publisher directly on startup and every 15 minutes. Choose an interval from 1 to 60 minutes or click **Refresh**. The desktop widget and panel menu share the same background transparency. It defaults to 50% and ranges from fully opaque at 0% to fully clear at 100%.

Local feeds and cross-domain images are allowed. Choose feeds you trust because their images can trigger requests to other hosts, including local services. Turn off **Show thumbnails** to skip image and favicon downloads. The reader checks RSS or Atom structure and displays text without running scripts. Article pages open in your browser only on request.

Scroll the article list with the mouse wheel, touchpad or scrollbar. By default six rows are visible and up to 50 articles appear newest first. Adjust the visible rows (1–10) and maximum articles (1–50) in Preferences. Turn off **Newest first** to alternate between feeds. Duplicate links and repeated IDs within each feed are skipped.

Opening an article dims its headline. The last 1,000 opened IDs are stored as hashes in local settings. **Clear read history** erases them. Turning tracking off hides read status and pauses recording.

Publication ages, summaries and thumbnails can be switched off independently. For visible stories, the widget requests images directly from feed image hosts. The widget does not fetch article pages for thumbnails. Google News entries without images can use publisher site icons. Unavailable images leave the row text-only. Thumbnails are cached under `$XDG_CACHE_HOME/news-tracker` (normally `~/.cache/news-tracker`). The cache keeps up to 100 images for a week.

If some feeds fail, the available ones still appear. If all fail, the last successful results remain until you change the feed list or restart.

## Troubleshooting

If the extension is missing, sign out and back in and check the Shell version. For failed updates, check that the URLs return XML feeds with article links. Responses over 2 MB are skipped.

## Rebuild and update

The GJS worker uses Soup for downloads, GdkPixbuf for thumbnails and the bundled [sax-js 1.6.1](https://github.com/isaacs/sax-js) parser ([Blue Oak license](https://blueoakcouncil.org/license/1.0.0)). Only the sax-js module wrapper was adapted for GJS. The worker parses HTML previews with [htmlparser2 10.1.0 and entities 7.0.1](htmlparser.js), bundled as a readable ES module with their license notices. Parsing and image decoding run outside the Shell UI thread.

```sh
gjs -m test-reader.js
glib-compile-schemas --strict --dry-run schemas
gnome-extensions pack --force --extra-source=LICENSE --extra-source=reader.js --extra-source=feeds.js --extra-source=sax.js --extra-source=htmlparser.js --extra-source=news-symbolic.svg .
gnome-extensions install --force ./news-tracker@stxlogic.com.shell-extension.zip
```

Sign out and back in after installing changed code.

## Remove

```sh
gnome-extensions disable news-tracker@stxlogic.com
gnome-extensions uninstall news-tracker@stxlogic.com
```

## License

News Tracker is licensed under the [GNU General Public License](LICENSE), version 2 or any later version at your option (`GPL-2.0-or-later`).

The bundled [sax-js parser](sax.js) retains its [Blue Oak Model License 1.0.0](https://blueoakcouncil.org/license/1.0.0).
