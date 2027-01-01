// SPDX-License-Identifier: GPL-2.0-or-later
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

// Shell can create overlapping instances when several extensions start together.
let activeTracker;
const ROW_HEIGHT = 64;

export default class NewsTracker extends Extension {
    /**
     * Builds the widget, connects settings and starts updates for the configured sources.
     */
    enable() {
        activeTracker?.disable();
        activeTracker = this;
        this._settings = this.getSettings();
        this._widget = new St.BoxLayout({
            reactive: true,
            style: 'width: 440px; spacing: 12px;',
            orientation: Clutter.Orientation.VERTICAL,
        });
        const header = new St.BoxLayout({style: 'spacing: 12px;'});
        header.add_child(new St.Label({text: 'News', y_align: Clutter.ActorAlign.CENTER,
            style: 'font-weight: bold; font-size: 1.4em;'}));
        this._status = new St.Label({x_expand: true, x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER, opacity: 210, style: 'font-size: 0.9em;'});
        header.add_child(this._status);
        const refresh = new St.Button({
            child: new St.Icon({icon_name: 'view-refresh-symbolic', icon_size: 18}),
            accessible_name: 'Refresh', can_focus: true, track_hover: true,
            style_class: 'news-tracker-refresh',
        });
        refresh.connect('clicked', () => this._refresh());
        header.add_child(refresh);
        this._widget.add_child(header);
        this._rows = [];
        this._stories = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        this._scroll = new St.ScrollView({style_class: 'news-scroll', overlay_scrollbars: false});
        this._scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        this._scroll.set_child(this._stories);
        this._scroll.vadjustment.connectObject('notify::value', () => this._queueImages(), this._widget);
        this._widget.add_child(this._scroll);
        this._clock = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
            this._updateRows();
            return GLib.SOURCE_CONTINUE;
        });

        this._changed = this._settings.connect('changed', (_settings, key) => {
            if (key === 'panel' || key === 'panel-position')
                this._setDisplay();
            else if (key === 'transparency')
                this._updateBackground();
            else if (['history', 'tracking', 'ages'].includes(key))
                this._updateRows();
            else if (key !== 'position')
                this._configure();
        });
        this._appearance = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._appearance.connectObject('changed::color-scheme', () => this._updateBackground(), this._widget);
        this._setDisplay();
        this._configure();
    }

    /**
     * Detaches the shared widget before destroying its container so pending updates still reach
     * the same actors after a mode switch.
     */
    _removeDisplay() {
        this._hidePreview();
        this._grab?.dismiss();
        this._grab = null;
        this._indicator?.menu.close(BoxPointer.PopupAnimation.NONE);
        this._widget.get_parent()?.remove_child(this._widget);
        this._indicator?.destroy();
        this._indicator = null;
        this._menu?.destroy();
        this._menu = null;
        this._desktop?.disconnectObject(this._widget);
        this._desktop?.destroy();
        this._desktop = null;
    }

    /**
     * Moves the widget into the panel menu or restores its desktop position and drag controls.
     */
    _setDisplay() {
        this._removeDisplay();
        if (this._settings.get_boolean('panel')) {
            this._createIndicator();
            this._indicator.menu.box.insert_child_at_index(this._widget, 0);
            this._updateBackground();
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
        this._desktop.connectObject('notify::allocation', () => {
            if (!this._grab)
                this._restorePosition();
        }, this._widget);
        this._desktop.connectObject('button-press-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                const [x, y] = event.get_coords();
                Main.layoutManager.setDummyCursorGeometry(x, y, 0, 0);
                this._menu.open();
                return Clutter.EVENT_STOP;
            }
            const source = global.stage.get_event_actor(event);
            if (event.get_button() !== 1 || source instanceof St.Button || this._scroll.contains(source))
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._offset = [x - this._desktop.x, y - this._desktop.y];
            this._grab = global.stage.grab(this._desktop);
            return Clutter.EVENT_STOP;
        }, this._widget);
        this._desktop.connectObject('motion-event', (_actor, event) => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._move(x - this._offset[0], y - this._offset[1]);
            return Clutter.EVENT_STOP;
        }, this._widget);
        this._desktop.connectObject('button-release-event', (_actor, event) => {
            if (event.get_button() !== 1 || !this._grab)
                return Clutter.EVENT_PROPAGATE;
            this._savePosition();
            this._grab.dismiss();
            this._grab = null;
            return Clutter.EVENT_STOP;
        }, this._widget);
    }

    /**
     * Adds the tracker to the configured panel section with a Preferences action.
     */
    _createIndicator() {
        this._indicator = new PanelMenu.Button(0.5, 'News Tracker');
        this._indicator.add_child(new St.Icon({
            gicon: new Gio.FileIcon({file: this.dir.get_child('news-symbolic.svg')}),
            style_class: 'system-status-icon', style: 'padding: 0 4px;',
        }));
        const menu = this._indicator.menu;
        menu.addAction('Preferences…', () => this.openPreferences());
        menu.connectObject('open-state-changed', (_menu, open) => {
            if (open)
                this._queueImages();
            else
                this._hidePreview();
        }, this._indicator);
        const side = ['left', 'center', 'right'][this._settings.get_uint('panel-position')];
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, side);
        this._addTooltip(this._indicator);
    }

    /**
     * Shows the extension name after a short hover and removes the label when the indicator is
     * destroyed.
     * @param {PanelMenu.Button} button The panel indicator that owns the tooltip.
     */
    _addTooltip(button) {
        const label = new St.Label({
            text: button.accessible_name, style_class: 'dash-label', visible: false,
        });
        Main.layoutManager.uiGroup.add_child(label);
        let timeout = 0;

        /**
         * Cancels any pending hover timeout and hides the tooltip.
         */
        const hide = () => {
            if (timeout)
                GLib.Source.remove(timeout);
            timeout = 0;
            label.hide();
        };

        button.connectObject('notify::hover', () => {
            hide();
            if (!button.hover || button.menu.isOpen)
                return;

            timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
                timeout = 0;
                const [x, y] = button.get_transformed_position();
                const monitor = Main.layoutManager.findMonitorForActor(button);
                if (monitor && button.mapped && button.hover && !button.menu.isOpen) {
                    label.show();
                    const left = Math.round(x + (button.width - label.width) / 2);
                    label.set_position(Math.clamp(left, monitor.x,
                        monitor.x + monitor.width - label.width), y + button.height + 6);
                }
                return GLib.SOURCE_REMOVE;
            });
        }, label);
        button.menu.connectObject('open-state-changed', hide, label);
        button.connectObject('notify::mapped', hide, label);
        button.connectObject('destroy', () => {
            hide();
            label.destroy();
        }, label);
    }

    /**
     * Applies the current color scheme and transparency to the active container without dimming
     * its contents.
     */
    _updateBackground() {
        const background = this._desktop ?? this._indicator.menu.box;
        const alpha = 1 - this._settings.get_int('transparency') / 100;
        const frame = this._desktop
            ? 'border-radius: 14px; padding: 18px;'
            : 'border-color: transparent; box-shadow: none;';
        const dark = this._appearance.get_string('color-scheme') === 'prefer-dark';
        this._widget.style_class = [dark ? '' : 'news-light', this._desktop ? '' : 'news-popup'].join(' ').trim();
        const rgb = dark ? '0, 0, 0' : '255, 255, 255';
        background.style = `${frame} background-color: rgba(${rgb}, ${alpha.toFixed(2)});
            color: ${dark ? 'white' : '#202124'}; text-shadow: 0 1px 4px ${dark ? 'black' : 'white'};`;
    }

    /**
     * Saves the monitor connector and offsets from its work area when dragging ends.
     */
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

    /**
     * Restores work-area offsets on the saved monitor. A temporary fallback to the primary
     * monitor leaves the saved connector intact.
     */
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

    /**
     * Finds the monitor containing a point in stage coordinates.
     * @param {number} x Horizontal stage coordinate.
     * @param {number} y Vertical stage coordinate.
     * @returns {?object} The matching monitor, or the primary monitor if available.
     */
    _monitorAt(x, y) {
        const layout = Main.layoutManager;
        return layout.monitors.find(m => x >= m.x && x < m.x + m.width &&
            y >= m.y && y < m.y + m.height) ?? layout.primaryMonitor;
    }

    /**
     * Clamps the desktop widget to the target monitor’s work area.
     * @param {number} x Requested left edge in stage coordinates.
     * @param {number} y Requested top edge in stage coordinates.
     * @param {object} [monitor] Target monitor, inferred from the point during dragging.
     */
    _move(x, y, monitor = this._monitorAt(x, y)) {
        if (!monitor)
            return;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this._desktop.set_position(
            Math.max(area.x, Math.min(x, area.x + area.width - this._desktop.width)),
            Math.max(area.y, Math.min(y, area.y + area.height - this._desktop.height)));
    }

    /**
     * Cancels the feed request and removes the recurring refresh timer.
     */
    _stop() {
        this._request?.cancel();
        this._request = null;
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = null;
    }

    /**
     * Cancels updates, disconnects settings and releases the widget and its display.
     */
    disable() {
        if (activeTracker !== this)
            return;
        activeTracker = null;
        this._stop();
        this._settings.disconnect(this._changed);
        GLib.Source.remove(this._clock);
        this._scroll.vadjustment.disconnectObject(this._widget);
        this._clearRows();
        this._removeDisplay();
        this._stories.destroy();
        this._scroll.destroy();
        this._status.destroy();
        this._widget.destroy();
        this._settings = null;
        this._scroll = null;
        this._appearance = null;
        this._widget = null;
        this._stories = null;
        this._status = null;
    }

    /**
     * Clears old rows, applies the visible height and schedules updates for up to five distinct
     * feeds.
     */
    _configure() {
        this._stop();
        this._clearRows();
        this._scroll.style = 'height: ' + this._settings.get_int('visible') * ROW_HEIGHT + 'px;';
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

    /**
     * Removes the expanded article and clears the selected headline.
     */
    _hidePreview() {
        this._preview?.destroy();
        this._preview = null;
        this._expanded = null;
    }

    /**
     * Records the article as read only if the browser launch succeeds and the same tracker
     * session is still active.
     * @param {object} story A parsed story with a URL and a stable ID.
     */
    _openArticle(story) {
        this._indicator?.menu.close();
        const settings = this._settings;
        const context = global.create_app_launch_context(0, -1);
        Gio.AppInfo.launch_default_for_uri_async(story.url, context, null, (_source, result) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(result);
                if (settings === this._settings && settings.get_boolean('tracking')) {
                    const ids = settings.get_strv('history').filter(id => id !== story.id);
                    settings.set_strv('history', [story.id, ...ids.slice(0, 999)]);
                }
            } catch (error) {
                logError(error);
            }
        });
    }

    /**
     * Expands or collapses a headline and scrolls the preview into view after layout.
     * @param {St.Button} button The headline that owns the preview.
     * @param {string} text Summary and publication time to display.
     * @param {?Function} openArticle Opens the article, or null for missing content.
     */
    _togglePreview(button, text, openArticle) {
        const collapse = this._expanded === button;
        const adjustment = this._scroll.vadjustment;
        this._hidePreview();
        this._queueImages();
        if (collapse)
            return;

        const details = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style: 'spacing: 6px; padding: 0 12px 10px 0;'});
        const label = new St.Label({text});
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        details.add_child(label);
        if (openArticle) {
            const link = new St.Button({label: 'Open article', can_focus: true,
                x_align: Clutter.ActorAlign.START, style_class: 'news-source', style: 'font-weight: bold;'});
            link.connect('clicked', openArticle);
            details.add_child(link);
        }
        this._stories.insert_child_above(details, button);
        this._expanded = button;
        this._preview = details;

        const signal = details.connect('notify::allocation', () => {
            details.disconnect(signal);
            const top = button.y;
            const bottom = top + button.height + details.height;
            adjustment.value = Math.min(top, Math.max(adjustment.value, bottom - adjustment.page_size));
        });
    }

    /**
     * Updates publication ages and read indicators without downloading the feeds again.
     */
    _updateRows() {
        const history = new Set(this._settings.get_boolean('tracking') ? this._settings.get_strv('history') : []);
        const ages = this._settings.get_boolean('ages');
        for (const {story, source, title} of this._rows) {
            const minutes = Math.floor((Date.now() / 1000 - story.date) / 60);
            const age = minutes < 1 ? 'Just now' : minutes < 60 ? minutes + 'm ago' :
                minutes < 1440 ? Math.floor(minutes / 60) + 'h ago' : Math.floor(minutes / 1440) + 'd ago';
            const ageLabel = ages && story.date ? `<span weight="normal"> · ${age}</span>` : '';
            source.clutter_text.set_markup(GLib.markup_escape_text(story.source, -1) + ageLabel);
            title.opacity = history.has(story.id) ? 175 : 255;
        }
    }

    /**
     * Debounces thumbnail loading while the visible rows change.
     */
    _queueImages() {
        if (this._imageTimer)
            GLib.Source.remove(this._imageTimer);
        this._imageTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._imageTimer = null;
            this._loadImages();
            return GLib.SOURCE_REMOVE;
        });
    }

    /**
     * Runs one thumbnail worker at a time and discards its results if a refresh has replaced the
     * rows.
     * @returns {Promise<void>} Resolves after the current batch finishes or when no work is needed.
     */
    async _loadImages() {
        if (this._imageJob || !this._settings.get_boolean('thumbnails'))
            return;
        const {value, page_size} = this._scroll.vadjustment;
        const visible = this._rows.filter(({button, story, attempted}) => story.image && !attempted &&
            button.y + button.height > value && button.y < value + page_size);
        if (!visible.length)
            return;
        const urls = [...new Set(visible.map(row => row.story.image))];
        const job = Gio.Subprocess.new(['gjs', '-m', this.path + '/reader.js', '--images',
            GLib.build_filenamev([GLib.get_user_cache_dir(), 'news-tracker'])],
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        Gio._promisify(job, 'communicate_utf8_async');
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
                    box.add_child(new St.Icon({gicon: new Gio.FileIcon({file}), icon_size: 56,
                        y_align: Clutter.ActorAlign.CENTER}));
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

    /**
     * Cancels thumbnail work and removes all headlines and previews.
     */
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

    /**
     * Rebuilds the list and restores the first visible story’s pixel offset after layout when
     * that story survives the refresh.
     * @param {object[]} stories Stories in display order.
     */
    _render(stories) {
        const adjustment = this._scroll.vadjustment;
        const offset = adjustment.value;
        const anchor = this._rows.find(({button}) => button.y + button.height > offset);
        const delta = anchor ? offset - anchor.button.y : 0;
        this._clearRows();
        for (const story of stories) {
            const box = new St.BoxLayout({style_class: 'news-row', x_expand: true,
                style: 'spacing: 14px; padding-right: 10px;'});
            const column = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
                x_expand: true, y_align: Clutter.ActorAlign.CENTER});
            const source = new St.Label({style_class: 'news-source', style: 'font-size: 0.85em; font-weight: bold;'});
            const title = new St.Label({text: story.title});
            title.clutter_text.line_wrap = true;
            title.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            column.add_child(source);
            column.add_child(title);
            box.add_child(column);
            const button = new St.Button({child: box, can_focus: true, accessible_name: story.title,
                track_hover: true, style: `height: ${ROW_HEIGHT}px; text-align: left; font-size: 1.05em;`, clip_to_allocation: true});

            /**
             * Opens the story associated with this headline or its preview.
             */
            const openArticle = () => this._openArticle(story);

            const text = [story.summary, story.date && new Date(story.date * 1000).toLocaleString()]
                .filter(Boolean).join('\n\n');
            if (!story.summary)
                button.connect('clicked', () => this._togglePreview(button, 'Unavailable', null));
            else if (this._settings.get_boolean('summaries'))
                button.connect('clicked', () => this._togglePreview(button, text, openArticle));
            else
                button.connect('clicked', openArticle);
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

    /**
     * Runs the feed reader and replaces the list only when it returns stories.
     * @returns {Promise<void>} Resolves after the update attempt or when a refresh is already running.
     */
    async _refresh() {
        if (this._request || !this._feeds.length)
            return;
        const request = new Gio.Cancellable();
        this._request = request;
        this._status.text = 'Updating…';
        try {
            const reader = Gio.Subprocess.new(['gjs', '-m', this.path + '/reader.js',
                String(this._settings.get_int('maximum')), String(this._settings.get_boolean('newest')), ...this._feeds],
                Gio.SubprocessFlags.STDOUT_PIPE);
            Gio._promisify(reader, 'communicate_utf8_async');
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
                this._status.text = 'Update failed · Check feeds or network';
        } finally {
            if (this._request === request)
                this._request = null;
        }
    }
}
