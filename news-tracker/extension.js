import Pango from 'gi://Pango';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
Gio._promisify(Gio.AppInfo, 'launch_default_for_uri_async');


export default class NewsTracker extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._widget = new St.BoxLayout({
            reactive: true,
            style: 'width: 380px; spacing: 14px; color: white;',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._widget.add_child(new St.Label({text: 'News', style: 'font-weight: bold; font-size: 1.2em;'}));
        this._status = new St.Label();
        this._widget.add_child(this._status);
        const refresh = new St.Button({
            label: 'Refresh now', can_focus: true, x_align: Clutter.ActorAlign.START,
            style: 'color: white; font-weight: bold;',
        });
        refresh.connect('clicked', () => this._refresh());
        this._widget.add_child(refresh);
        this._rows = [];
        this._stories = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        this._scroll = new St.ScrollView({overlay_scrollbars: true});
        this._scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        this._scroll.set_child(this._stories);
        this._scroll.vadjustment.connectObject('notify::value', () => {
            this._hidePreview();
            this._queueImages();
        }, this._widget);
        this._widget.add_child(this._scroll);
        this._clock = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
            this._updateRows();
            return GLib.SOURCE_CONTINUE;
        });

        this._changed = this._settings.connect('changed', (_settings, key) => {
            if (key === 'panel')
                this._setDisplay();
            else if (key === 'transparency')
                this._updateBackground();
            else if (['history', 'tracking', 'ages'].includes(key))
                this._updateRows();
            else if (key !== 'position')
                this._configure();
        });
        this._setDisplay();
        this._configure();
    }

    _removeDisplay() {
        this._hidePreview();
        this._grab?.dismiss();
        this._grab = null;
        this._indicator?.menu.close(BoxPointer.PopupAnimation.NONE);
        this._widget.get_parent()?.remove_child(this._widget);
        this._indicator?.container.hide();
        this._menu?.destroy();
        this._menu = null;
        this._desktop?.destroy();
        this._desktop = null;
    }

    _setDisplay() {
        this._removeDisplay();
        if (this._settings.get_boolean('panel')) {
            if (!this._indicator)
                this._createIndicator();
            this._indicator.menu.box.insert_child_at_index(this._widget, 0);
            this._updateBackground();
            this._indicator.container.show();
            return;
        }

        this._desktop = new St.BoxLayout({reactive: true});
        this._desktop.add_child(this._widget);
        this._updateBackground();
        this._menu = new PopupMenu.PopupMenu(Main.layoutManager.dummyCursor, 0, St.Side.TOP);
        this._menu.addAction('Preferences…', () => this.openPreferences());
        Main.layoutManager.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        new PopupMenu.PopupMenuManager(this._desktop).addMenu(this._menu);

        // Keep the widget on the wallpaper layer when Mutter restacks windows.
        Main.layoutManager._backgroundGroup.add_child(this._desktop);
        this._restorePosition();
        Main.layoutManager.connectObject('monitors-changed', () => this._restorePosition(), this._desktop);
        this._desktop.connect('notify::allocation', () => {
            if (!this._grab)
                this._restorePosition();
        });
        this._desktop.connect('button-press-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                const [x, y] = event.get_coords();
                Main.layoutManager.setDummyCursorGeometry(x, y, 0, 0);
                this._menu.open();
                return Clutter.EVENT_STOP;
            }
            if (event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._offset = [x - this._desktop.x, y - this._desktop.y];
            this._grab = global.stage.grab(this._desktop);
            return Clutter.EVENT_STOP;
        });
        this._desktop.connect('motion-event', (_actor, event) => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._move(x - this._offset[0], y - this._offset[1]);
            return Clutter.EVENT_STOP;
        });
        this._desktop.connect('button-release-event', (_actor, event) => {
            if (event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;
            if (this._grab) {
                this._savePosition();
                this._grab.dismiss();
            }
            this._grab = null;
            return Clutter.EVENT_STOP;
        });
    }

    _createIndicator() {
        this._indicator = new PanelMenu.Button(0.5, 'News Tracker');
        this._indicator.add_child(new St.Icon({
            gicon: new Gio.FileIcon({file: this.dir.get_child('news-symbolic.svg')}),
            style_class: 'system-status-icon',
        }));
        const menu = this._indicator.menu;
        menu.addAction('Preferences…', () => this.openPreferences());
        menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._queueImages();
            else
                this._hidePreview();
        });
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    _updateBackground() {
        const background = this._desktop ?? this._indicator.menu.box;
        const alpha = 1 - this._settings.get_int('transparency') / 100;
        const frame = this._desktop
            ? 'border-radius: 14px; padding: 18px;'
            : 'border-color: transparent; box-shadow: none;';
        background.style = `background-color: rgba(0, 0, 0, ${alpha.toFixed(2)});
            ${frame} color: white; text-shadow: 0 1px 4px black;`;
    }

    _savePosition() {
        const {x, y} = this._desktop;
        const monitor = this._monitorAt(x, y);
        if (!monitor)
            return;
        const logical = global.backend.get_monitor_manager().get_logical_monitors()
            .find(m => m.get_number() === monitor.index);
        const connector = logical?.get_monitors()[0]?.get_connector();
        if (!connector)
            return;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this._settings.set_value('position', new GLib.Variant('(sii)',
            [connector, Math.round(x - area.x), Math.round(y - area.y)]));
    }

    _restorePosition() {
        const [connector, x, y] = this._settings.get_value('position').deepUnpack();
        const layout = Main.layoutManager;
        const index = connector ? global.backend.get_monitor_manager().get_monitor_for_connector(connector) : -1;
        const monitor = layout.monitors[index] ?? layout.primaryMonitor;
        if (monitor) {
            const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
            this._move(area.x + x, area.y + y, monitor);
        }
    }

    _monitorAt(x, y) {
        const layout = Main.layoutManager;
        return layout.monitors.find(m => x >= m.x && x < m.x + m.width &&
            y >= m.y && y < m.y + m.height) ?? layout.primaryMonitor;
    }

    _move(x, y, monitor = this._monitorAt(x, y)) {
        if (!monitor)
            return;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this._desktop.set_position(
            Math.max(area.x, Math.min(x, area.x + area.width - this._desktop.width)),
            Math.max(area.y, Math.min(y, area.y + area.height - this._desktop.height)));
    }

    _stop() {
        this._request?.cancel();
        this._request = null;
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = null;
    }

    disable() {
        this._stop();
        this._settings.disconnect(this._changed);
        GLib.Source.remove(this._clock);
        this._scroll.vadjustment.disconnectObject(this._widget);
        this._clearRows();
        this._settings = this._scroll = null;
        this._removeDisplay();
        this._indicator?.destroy();
        this._indicator = null;
        this._widget.destroy();
        this._widget = this._stories = this._status = null;
    }

    _configure() {
        this._stop();
        this._clearRows();
        this._scroll.style = 'height: ' + this._settings.get_int('visible') * 76 + 'px;';
        this._feeds = [...new Set(this._settings.get_string('feeds').split(/\s+/).filter(Boolean))].slice(0, 5);
        this._status.text = 'Add feeds in Preferences';
        if (!this._feeds.length)
            return;
        this._refresh();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            this._settings.get_int('minutes') * 60, () => {
                this._refresh();
                return GLib.SOURCE_CONTINUE;
            });
    }

    _hidePreview() {
        if (this._hoverTimer)
            GLib.Source.remove(this._hoverTimer);
        this._hoverTimer = null;
        this._preview?.destroy();
        this._preview = null;
    }

    _previewStory(button, story) {
        this._hidePreview();
        if (!button.hover || !this._settings.get_boolean('summaries'))
            return;
        const text = [story.summary, story.date && new Date(story.date * 1000).toLocaleString()]
            .filter(Boolean).join('\n\n');
        if (!text)
            return;
        this._hoverTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 450, () => {
            this._hoverTimer = null;
            const label = new St.Label({text, style_class: 'dash-label',
                style: 'width: 320px; padding: 12px; background-color: #242424; color: white; border-radius: 10px;'});
            label.clutter_text.line_wrap = true;
            label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            Main.layoutManager.uiGroup.add_child(label);
            this._preview = label;
            const [x, y] = button.get_transformed_position();
            const area = Main.layoutManager.getWorkAreaForMonitor(this._monitorAt(x, y).index);
            const width = label.get_preferred_width(-1)[1];
            const height = label.get_preferred_height(width)[1];
            const below = y + button.height + 4;
            label.set_position(Math.max(area.x, Math.min(x, area.x + area.width - width)),
                below + height <= area.y + area.height ? below : Math.max(area.y, y - height - 4));
            return GLib.SOURCE_REMOVE;
        });
    }

    _updateRows() {
        const history = new Set(this._settings.get_boolean('tracking') ? this._settings.get_strv('history') : []);
        const ages = this._settings.get_boolean('ages');
        for (const {story, source, title} of this._rows) {
            const minutes = Math.floor((Date.now() / 1000 - story.date) / 60);
            const age = minutes < 1 ? 'Just now' : minutes < 60 ? minutes + 'm ago' :
                minutes < 1440 ? Math.floor(minutes / 60) + 'h ago' : Math.floor(minutes / 1440) + 'd ago';
            source.text = story.source + (ages && story.date ? ' · ' + age : '');
            title.style = history.has(story.id) ? 'color: #bcbcbc;' : 'color: white; font-weight: bold;';
        }
    }

    _queueImages() {
        if (this._imageTimer)
            GLib.Source.remove(this._imageTimer);
        this._imageTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._imageTimer = null;
            this._loadImages();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _loadImages() {
        if (this._imageJob || !this._settings.get_boolean('thumbnails'))
            return;
        const {value, page_size} = this._scroll.vadjustment;
        const visible = this._rows.filter(({button, story, attempted}) => story.image && !attempted &&
            button.y + button.height > value && button.y < value + page_size);
        if (!visible.length)
            return;
        const urls = [...new Set(visible.map(row => row.story.image))];
        const job = Gio.Subprocess.new(['python3', '-I', this.path + '/reader.py', '--images',
            GLib.build_filenamev([GLib.get_user_cache_dir(), 'news-tracker'])],
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        this._imageJob = job;
        visible.forEach(row => row.attempted = true);
        try {
            const [output] = await job.communicate_utf8_async(JSON.stringify(urls), null);
            if (this._imageJob !== job || !output)
                return;
            const paths = JSON.parse(output);
            for (const {box, story} of visible) {
                if (paths[story.image]) {
                    const file = Gio.File.new_for_path(paths[story.image]);
                    box.insert_child_at_index(new St.Icon({gicon: new Gio.FileIcon({file}), icon_size: 56,
                        y_align: Clutter.ActorAlign.CENTER}), 0);
                }
            }
        } catch (error) {
            if (this._imageJob === job)
                logError(error);
        } finally {
            if (this._imageJob === job) {
                this._imageJob = null;
                this._queueImages();
            }
        }
    }

    _clearRows() {
        this._hidePreview();
        if (this._imageTimer)
            GLib.Source.remove(this._imageTimer);
        this._imageTimer = null;
        this._imageJob?.force_exit();
        this._imageJob = null;
        this._rows = [];
        this._stories.destroy_all_children();
    }

    _render(stories) {
        const adjustment = this._scroll.vadjustment;
        const offset = adjustment.value;
        const anchor = this._rows.find(({button}) => button.y + button.height > offset);
        const delta = anchor ? offset - anchor.button.y : 0;
        this._clearRows();
        for (const story of stories) {
            const box = new St.BoxLayout({style: 'spacing: 12px; padding-right: 12px;'});
            const column = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
                x_expand: true, y_align: Clutter.ActorAlign.CENTER});
            const source = new St.Label({style: 'color: #99c1f1; font-size: 0.85em; font-weight: bold;'});
            const title = new St.Label({text: story.title, style: 'font-weight: bold;'});
            title.clutter_text.line_wrap = true;
            title.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            column.add_child(source);
            column.add_child(title);
            box.add_child(column);
            const button = new St.Button({child: box, can_focus: true, accessible_name: story.title,
                track_hover: true, style: 'height: 76px; text-align: left;', clip_to_allocation: true});
            button.connect('notify::hover', () => this._previewStory(button, story));
            button.connect('clicked', async () => {
                this._indicator?.menu.close();
                const settings = this._settings;
                try {
                    await Gio.AppInfo.launch_default_for_uri_async(story.url, global.create_app_launch_context(0, -1), null);
                    if (settings === this._settings && settings.get_boolean('tracking')) {
                        const ids = settings.get_strv('history').filter(id => id !== story.id);
                        settings.set_strv('history', [story.id, ...ids.slice(0, 999)]);
                    }
                } catch (error) {
                    logError(error);
                }
            });
            this._stories.add_child(button);
            this._rows.push({button, box, story, title, source});
        }
        this._updateRows();
        const target = offset && this._rows.find(row => row.story.id === anchor?.story.id);
        if (target) {
            const signal = target.button.connect('notify::allocation', () => {
                target.button.disconnect(signal);
                adjustment.value = target.button.y + delta;
            });
        }
        this._queueImages();
    }

    async _refresh() {
        if (this._request || !this._feeds.length)
            return;
        const request = new Gio.Cancellable();
        this._request = request;
        this._status.text = 'Updating…';
        try {
            const reader = Gio.Subprocess.new(['python3', '-I', this.path + '/reader.py',
                String(this._settings.get_int('maximum')), String(this._settings.get_boolean('newest')), ...this._feeds],
                Gio.SubprocessFlags.STDOUT_PIPE);
            const id = request.connect(() => reader.force_exit());
            let output;
            try {
                [output] = await reader.communicate_utf8_async(null, request);
            } finally {
                request.disconnect(id);
            }
            if (request.is_cancelled())
                return;
            const {stories, failed} = JSON.parse(output);
            if (!stories.length)
                throw new Error('No headlines');
            this._render(stories);
            const time = GLib.DateTime.new_now_local().format('%H:%M');
            this._status.text = 'Updated ' + time + (failed ? ' · Unavailable feeds: ' + failed : '');
        } catch {
            if (!request.is_cancelled())
                this._status.text = 'Update failed · Check feeds or connection';
        } finally {
            if (this._request === request)
                this._request = null;
        }
    }
}
