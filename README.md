# GNOME Shell 50 extensions

## Stock Tracker

Follow up to 12 stocks in the GNOME top bar without an account or API key. Click the ticker to see prices, daily changes, and quote times. The tracker requests quotes directly from Yahoo Finance and may show delayed data.

**[Install Stock Tracker without signing out](stock-tracker/README.md#first-install)** · [Configure the watchlist](stock-tracker/README.md#preferences)

## Transparent Hello World

A GNOME Shell 50 extension that displays a draggable “Hello, world!” label with a transparent background.

### Install without signing out (GNOME Shell 50)

If you already installed the bundle, skip to **Load it in this session**.
Otherwise, run these commands from this directory:

```sh
gnome-extensions pack --force .
gnome-extensions install ./hello-world-window@local.shell-extension.zip
```

#### Load it in this session

GNOME Shell can report “extension does not exist” after a local install because it hasn't discovered the new directory yet. On GNOME 50, press **Alt+F2**, type **lg**, and press **Enter** to open Looking Glass. Paste this single line into **Evaluator** and press **Enter**:

```js
const uuid = 'hello-world-window@local'; const manager = Main.extensionManager; const dir = Gio.File.new_for_path(global.userdatadir).resolve_relative_path('extensions/' + uuid); if (!manager.lookup(uuid) && global.settings.get_boolean('allow-extension-installation')) await manager.loadExtension(manager.createExtensionObject(uuid, dir, 2)); manager.enableExtension(uuid)
```

Press **Esc** to close Looking Glass. The label should appear near the upper left of your primary display. Check its state with `gnome-extensions info hello-world-window@local`.

This uses GNOME 50's internal extension manager (type `2` means a per-user extension). Once registered, you can use `gnome-extensions enable hello-world-window@local` normally. This step doesn't reload edits to an already loaded extension.

Drag the label to move it. To remove it, disable and uninstall the extension:

```sh
gnome-extensions disable hello-world-window@local
gnome-extensions uninstall hello-world-window@local
```
