---
name: gnome-extension
description: Create, modify, review, or package GNOME Shell extensions in this repository using stock-tracker as the baseline for desktop widgets.
---

# GNOME Shell extensions

Read the relevant files in `stock-tracker/` before starting. Use its desktop behavior and delivery workflow for new widgets. Keep the watchlist, quote table, provider and polling logic specific to Stock Tracker.

## Every extension

- Keep each extension in its own `<slug>/` directory. For new projects default to GNOME Shell 50 and `<slug>@local`. Preserve existing UUIDs and declared versions. Set name, description, version, uuid and shell-version in `metadata.json`.
- In `extension.js`, use GJS ES modules and a default export extending `Extension`. Create Shell UI and connect signals in `enable()`. In `disable()`, cancel pending work, remove timers, disconnect signals, dismiss grabs, destroy menus and actors, and clear references. Prevent late callbacks from touching destroyed UI.
- For user settings, match `settings-schema` to `schemas/org.gnome.shell.extensions.<slug>.gschema.xml` and its schema ID. Use `getSettings()` in both processes. Build native Adwaita preferences in `prefs.js` with `ExtensionPreferences.fillPreferencesWindow()`. Apply changes live.

## Desktop widget minimum

- Create a reactive St actor behind normal windows. Stock Tracker uses the private `Main.layoutManager._backgroundGroup` on Shell 50 to survive window restacking. Recheck that API when changing Shell targets. Put the right-click Preferences menu in `Main.layoutManager.uiGroup` and call `openPreferences()`.
- Provide background transparency from 0% to 100%, default 50%. Change only the background alpha. Keep text readable with a shadow and controls focusable.
- Drag with the primary button, preserving the pointer offset and using a stage grab until release. Keep child controls clickable. Clamp the widget to the monitor work area.
- On release save `position` as a GSettings `(sii)` tuple containing the monitor connector and work-area-relative x and y. Restore on enable, monitor changes and size changes outside a drag. Temporarily fall back to the primary monitor without overwriting the saved location.

## Delivery and checks

- Include a README covering installation, registration, enabling, settings, troubleshooting, removal and rebuilding. Adapt `stock-tracker/reload.sh` with the new UUID and name. Keep it executable and verify activation with a bounded wait. Toggling preserves settings but does not install edits or clear Shell’s JavaScript cache. Document signing out and back in after installing changed code.
- Run available project checks. From the extension directory run `glib-compile-schemas --strict --dry-run schemas` when schemas exist, then `gnome-extensions pack --force .`. Include the rebuilt `<uuid>.shell-extension.zip` and verify its contents.
- In a test Shell session check enable, disable and re-enable for duplicate actors or handlers. For widgets check stacking, drag and release, monitor disconnect and return, persistence, right-click preferences and both transparency extremes. Report which checks ran and any untested runtime behavior.
