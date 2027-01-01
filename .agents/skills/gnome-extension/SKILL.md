---
name: gnome-extension
description: Create, modify, review, or package GNOME Shell extensions in this repository using the shared desktop and top panel format.
---

# GNOME Shell extensions

Every new extension follows the shared Stock Tracker, Weather Tracker and News Tracker format. Start with `stock-tracker/` for display switching, preferences and styling. Consult `weather-tracker/` for tabs and `news-tracker/` for article lists. Keep content and provider logic specific to each extension.

## Every extension

- Keep each extension in its own `<slug>/` directory. For new projects default to GNOME Shell 50 and `<slug>@stxlogic.com`. Preserve existing UUIDs and declared versions. Set name, description, uuid and shell-version in `metadata.json`.
- In `extension.js`, use GJS ES modules and a default export extending `Extension`. Keep module initialization and the extension constructor limited to static resources. Create runtime objects, connect signals and schedule work in `enable()`. In `disable()`, cancel pending work, remove every pending main loop source (including one-shot timers and idles), disconnect signals, dismiss grabs, destroy menus and actors, and clear references and dynamic module state. Prevent late callbacks from touching destroyed UI.
- For user settings, match `settings-schema` to `schemas/org.gnome.shell.extensions.<slug>.gschema.xml` and its schema ID. Use the path `/org/gnome/shell/extensions/<slug>/`. Use `getSettings()` in both processes. Build native Adwaita preferences in `prefs.js` with `ExtensionPreferences.fillPreferencesWindow()`. Apply changes live.
- Check imports transitively. Keep Gtk, Gdk and Adw out of Shell, and St, Shell, Meta and Clutter out of preferences. Replace deprecated ByteArray, Lang and Mainloop with text encoders/decoders, ES classes and GLib timers.
- Keep JavaScript readable, including vendored modules. Avoid minification, obfuscation and routine polling logs. Use GJS for helper scripts unless technically impossible. Never bundle binary executables or libraries. Ensure child processes exit cleanly.
- Never collect usage telemetry. Document external services and data sent. Disclose clipboard access in the description, provide no default clipboard shortcuts and require explicit user interaction before sharing clipboard data.
- Put a multiline JSDoc block (`/** … */`) immediately above every project-owned function, class method and named arrow helper, including private methods, preferences, workers and test helpers. Leave one blank line between functions, before the next block. Preserve vendored code.
- Start with a concise description. Give each parameter a typed `@param {type} name Description.` in signature order. Mark optional defaults as `[name=value]`. Include a typed `@returns` for values and promises, naming units and fallback values where applicable. Document meaningful exceptions with `@throws`. Check coverage when adding or changing functions.
- Scope async wrappers to owned instances. Avoid modifying shared prototypes or static GI methods.
- License new trackers under `GPL-2.0-or-later`. Add an SPDX header to `extension.js`, a full GPLv2 `LICENSE` in each directory and a README license statement. Preserve third-party notices and include `--extra-source=LICENSE` in both build paths.

## Shared layout and appearance

- Move one content actor between desktop and panel. Close the old menu and detach the content before destroying its container. Preserve refresh state and the saved desktop position.
- Use a bold 1.4em title, smaller status label and, for refreshable data, a trailing 18px `view-refresh-symbolic` button named “Refresh”. Match the round button, hover and keyboard focus styles in `stock-tracker/stylesheet.css`. Prefix CSS classes per extension.
- Follow `org.gnome.desktop.interface` changes to `color-scheme` live. Use white text on black for `prefer-dark` and #202124 on white otherwise. Match the trackers’ text shadows and theme-specific control colors.
- Bind “Background transparency” to `transparency` (integer 0–100, default 50). Apply alpha `1 - transparency / 100` only to the desktop container or panel menu box. Use 18px desktop padding and rounded corners (14px by default). Give the popup a transparent border and no box shadow.

## Top panel

- Bind “Show in top panel” to `panel` (boolean, default false). Bind “Panel position” to `panel-position` (unsigned 0 Left, 1 Center, 2 Right, default 2). Enable the selector only in panel mode. Apply both changes immediately.
- Register a named `PanelMenu.Button` with `Main.panel.addToStatusArea(this.uuid, indicator, 0, side)`. Use a distinctive symbolic status icon and a hover tooltip showing the extension name. Clean up tooltip timers and actors on removal.
- Clicking the icon opens the widget above a “Preferences…” action calling `openPreferences()`. Turning panel mode off restores the desktop widget.

## Desktop

- Create a reactive St actor behind normal windows. Stock Tracker uses the private `Main.layoutManager._backgroundGroup` on Shell 50 to survive window restacking. Recheck that API when changing Shell targets. Put the right-click Preferences menu in `Main.layoutManager.uiGroup` and call `openPreferences()`.
- Drag with the primary button, preserving the pointer offset and using a stage grab until release. Keep child controls clickable. Clamp the widget to the monitor work area.
- On release save `position` as a GSettings `(sii)` tuple containing the monitor connector and work-area-relative x and y. Restore on enable, monitor changes and size changes outside a drag. Temporarily fall back to the primary monitor without overwriting the saved location.

## Delivery and checks

- Add the slug to the root `install.sh` default list, accepted names and usage text. Include each extra runtime module and bundled icon via `--extra-source` in both installer and README build commands. Document `./install.sh <slug>` and the no-argument install for all extensions.
- Link each tracker from the root README. Include a per-extension README covering both modes, installation, registration, enabling, settings, troubleshooting, removal and rebuilding. Document signing out and back in after installing changed code.
- Run available project checks. From the extension directory run `glib-compile-schemas --strict --dry-run schemas` when schemas exist, then `gnome-extensions pack --force .` with the same extra sources as the installer. Verify the contents of the rebuilt `<uuid>.shell-extension.zip`. Keep generated ZIPs out of Git.
- Run `shexli` on each rebuilt upload ZIP. Use a virtual environment outside the extension directory. From the extension directory, run the following in Bash.

  ```bash
  venv_dir=$(mktemp -d) &&
    virtualenv "$venv_dir" &&
    . "$venv_dir/bin/activate" &&
    python -m pip install -U shexli &&
    uuid=$(python -c 'import json; print(json.load(open("metadata.json"))["uuid"])') &&
    shexli "$uuid.shell-extension.zip"
  ```

- Read the findings even when the exit code is zero. Fix confirmed issues, rebuild and rerun the ZIP check. Report final error and warning counts per package. For `EGO-P-007`, check whether a separate GJS process loads the flagged modules. For News Tracker, verify the subprocess calls in `extension.js` and run `gjs -m reader.js 5 false` from the extracted ZIP. Keep required worker files and explain any verified false positives.
- In a test Shell session check enable, disable and re-enable for duplicate actors or handlers. Switch between desktop and all three panel positions. Check the tooltip, both Preferences actions, live light/dark changes, keyboard focus and transparency extremes in both modes. Check desktop stacking, drag and release, monitor disconnect and return, and persistence. Report which checks ran and any untested runtime behavior.

## Before submitting to extensions.gnome.org

Recheck the [official GNOME Shell extension review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) against the actual upload. Local packaging alone does not establish eligibility.

- Verify the name, description, UUID and public project URL for issue reports. List only supported stable Shell releases and at most one current development release. Omit the deprecated `version` field from submissions since the site assigns it. Keep local versioning separate.
- Omit `session-modes` for normal desktop use. If lock-screen operation is essential, explain why in a `disable()` comment, disconnect keyboard signals while locked and always perform full cleanup on disable.
- Inspect the ZIP with `unzip -Z1`. Include schema XML, runtime files and required licenses and attribution. Exclude install scripts, tests, translation sources and unused media. Check any GResource paths start with `/org/gnome/Shell/Extensions/`.
- Verify GPL-compatible licensing and credit reused extension code in distributed files. Check permissions for third-party assets and trademarks. Review screenshots, listing text and bundled content for Code of Conduct compliance. Avoid political promotion.
- GNOME rejects AI-generated extensions. AI assistance is allowed for learning and development. The submitting developer should understand and explain the code. Verify API calls, remove unused code and prompt comments, and test both Shell and preferences before submission.
