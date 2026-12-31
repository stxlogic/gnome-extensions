// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

/**
 * Formats a signed percentage and clears stale gain or loss styling when no quote is available.
 * @param {St.Label} label The change column to update.
 * @param {?number} change Percentage change, or null when unavailable.
 */
function showChange(label, change) {
    const arrow = change > 0 ? '▲' : change < 0 ? '▼' : '•';
    label.text = Number.isFinite(change) ? `${arrow} ${Math.abs(change).toFixed(2)}%` : '—';
    label.style_class = change > 0 ? 'stock-gain' : change < 0 ? 'stock-loss' : null;
}

/**
 * Compares the latest extended-hours minute with the preceding regular close.
 * Keeps the latest minute per symbol across incomplete or delayed responses.
 * @param {?object} chart Yahoo chart result, or null on a failed refresh.
 * @param {object} [row={}] Quote row holding the last usable extended-hours minute.
 * @returns {?number} Percentage change, or null without a matching quote.
 */
function extendedHoursChange(chart, row = {}) {
    const {regularMarketPrice, regularMarketTime, currentTradingPeriod} = chart?.meta ?? {};
    const {pre, regular, post} = currentTradingPeriod ?? {};
    const now = Date.now() / 1000;
    const beforeOpen = now >= pre?.start && now < pre.end && now < regular?.start;
    const session = beforeOpen ? pre : post;
    const cached = row.extended;
    if (cached && (session ? session.start !== cached.start :
        now >= cached.end || regularMarketTime >= cached.end))
        row.extended = null;

    const closes = chart?.indicators?.quote?.[0]?.close;
    // Yahoo sometimes timestamps the regular close a few seconds into the first post-market bar.
    // During pre-market the most recent regular quote is still the previous close.
    const validClose = beforeOpen ? regularMarketTime < pre.start :
        regularMarketTime >= regular?.start && regularMarketTime < post?.start + 60;
    if (session && closes && Number.isFinite(regularMarketPrice) && regularMarketPrice > 0 &&
        validClose) {
        for (let i = (chart.timestamp?.length ?? 0) - 1; i >= 0; i--) {
            const time = chart.timestamp[i];
            if (time < session.start || time >= session.end || !Number.isFinite(time) ||
                !Number.isFinite(closes[i]) || closes[i] <= 0)
                continue;
            if (!row.extended || time >= row.extended.time)
                row.extended = {start: session.start, end: session.end, time, price: closes[i], close: regularMarketPrice};
            break;
        }
    }
    return row.extended ? (row.extended.price / row.extended.close - 1) * 100 : null;
}

// Shell can create overlapping instances when several extensions start together.
let activeTracker;

export default class StockTracker extends Extension {
    /**
     * Builds the widget, connects settings and starts updates for the configured sources.
     */
    enable() {
        activeTracker?.disable();
        activeTracker = this;
        this._settings = this.getSettings();
        this._session = new Soup.Session({timeout: 12, user_agent: 'Mozilla/5.0 StockTracker/1'});
        Gio._promisify(this._session, 'send_and_read_async');
        this._widget = new St.BoxLayout({
            reactive: true,
            orientation: Clutter.Orientation.VERTICAL,
        });
        const header = new St.BoxLayout({style: 'spacing: 12px;'});
        header.add_child(new St.Label({text: 'Stocks', y_align: Clutter.ActorAlign.CENTER,
            style: 'font-weight: bold; font-size: 1.4em;'}));
        this._status = new St.Label({x_expand: true, x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER, opacity: 210, style: 'font-size: 0.9em;'});
        header.add_child(this._status);
        const refresh = new St.Button({
            child: new St.Icon({icon_name: 'view-refresh-symbolic', icon_size: 18}),
            accessible_name: 'Refresh', can_focus: true, track_hover: true,
            y_align: Clutter.ActorAlign.CENTER, style_class: 'stock-tracker-refresh',
        });
        refresh.connect('clicked', () => this._refresh());
        header.add_child(refresh);
        this._widget.add_child(header);
        this._quotes = new St.BoxLayout({style: 'spacing: 22px;'});
        this._widget.add_child(this._quotes);
        this._widget.style = 'spacing: 14px;';
        this._changed = this._settings.connect('changed', (_settings, key) => {
            if (key === 'panel' || key === 'panel-position')
                this._setDisplay();
            else if (key === 'transparency')
                this._updateBackground();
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
            if (event.get_button() !== 1 || source instanceof St.Button || source instanceof St.ScrollView)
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
            if (event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;
            if (this._grab) {
                this._savePosition();
                this._grab.dismiss();
            }
            this._grab = null;
            return Clutter.EVENT_STOP;
        }, this._widget);
    }

    /**
     * Adds the tracker to the configured panel section with a Preferences action.
     */
    _createIndicator() {
        this._indicator = new PanelMenu.Button(0.5, 'Stock Tracker');
        this._indicator.add_child(new St.Icon({
            gicon: new Gio.FileIcon({file: this.dir.get_child('stocks-symbolic.svg')}),
            style_class: 'system-status-icon', style: 'padding: 0 4px;',
        }));
        this._indicator.menu.addAction('Preferences…', () => this.openPreferences());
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
        this._widget.style_class = [dark ? '' : 'stock-light', this._desktop ? '' : 'stock-popup'].join(' ').trim();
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
     * Cancels the current quote batch and removes the recurring refresh timer.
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
        this._session.abort();
        this._removeDisplay();
        this._quotes.destroy();
        this._status.destroy();
        this._widget.destroy();
        this._appearance = null;
        this._widget = null;
        this._quotes = null;
        this._status = null;
        this._rows = null;
        this._session = null;
        this._settings = null;
    }

    /**
     * Rebuilds the quote table for up to twelve distinct symbols and restarts polling.
     */
    _configure() {
        this._stop();
        this._quotes.destroy_all_children();
        const symbols = this._settings.get_string('symbols').toUpperCase()
            .split(/[,\s]+/).filter(s => /^[A-Z0-9^][A-Z0-9.=^-]{0,19}$/.test(s));
        const columns = ['Symbol', 'Price', 'Day', 'Extended hours', 'Quote time'].map(title => {
            const column = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style: 'spacing: 9px;',
            });
            column.add_child(new St.Label({text: title, style: 'font-weight: bold;'}));
            this._quotes.add_child(column);
            return column;
        });
        this._rows = [...new Set(symbols)].slice(0, 12).map(symbol => {
            const [, priceLabel, changeLabel, extendedHoursLabel, timeLabel] = columns.map((column, index) => {
                const cell = new St.Label({
                    text: index === 0 ? symbol : '—',
                    x_align: index === 0 ? Clutter.ActorAlign.START : Clutter.ActorAlign.END,
                });
                column.add_child(cell);
                return cell;
            });
            return {symbol, priceLabel, changeLabel, extendedHoursLabel, timeLabel};
        });
        this._quotes.visible = this._rows.length > 0;
        this._status.text = 'Add symbols in Preferences';
        if (!this._rows.length)
            return;

        this._refresh();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            60 * this._settings.get_int('minutes'), () => {
                this._refresh();
                return GLib.SOURCE_CONTINUE;
            });
    }

    /**
     * Shares a cancellation token across the watchlist so an older batch cannot overwrite the
     * status of a newer one.
     * @returns {Promise<void>} Resolves when all quotes settle or no refresh is needed.
     */
    async _refresh() {
        if (this._request || !this._rows.length)
            return;
        const request = new Gio.Cancellable();
        this._request = request;
        this._status.text = 'Refreshing…';
        await Promise.all(this._rows.map(row => this._quote(row, request)));
        if (request.is_cancelled())
            return;
        this._request = null;
        const time = GLib.DateTime.new_now_local().format('%H:%M:%S');
        this._status.text = `Checked ${time} · Quotes may be delayed`;
    }

    /**
     * Fetches one chart and updates the regular and extended-hours columns unless the batch was
     * cancelled.
     * @param {object} row The symbol and its table labels.
     * @param {Gio.Cancellable} request Cancellation token shared by the batch.
     * @returns {Promise<void>} Resolves after the quote attempt.
     */
    async _quote(row, request) {
        const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
            encodeURIComponent(row.symbol) + '?interval=1m&range=1d&includePrePost=true';
        try {
            const message = Soup.Message.new('GET', url);
            const bytes = await this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, request);
            if (request.is_cancelled())
                return;
            if (message.status_code !== 200)
                throw new Error('Quote unavailable');
            const chart = JSON.parse(new TextDecoder().decode(bytes.get_data())).chart.result[0];
            const {regularMarketPrice: price, currency, regularMarketTime} = chart.meta;
            const close = chart.meta.previousClose ?? chart.meta.chartPreviousClose;
            if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(regularMarketTime))
                throw new Error('Invalid quote');
            const change = Number.isFinite(close) && close > 0 ? (price / close - 1) * 100 : null;
            const time = GLib.DateTime.new_from_unix_local(regularMarketTime).format('%b %d %H:%M');
            row.priceLabel.text = `${price.toFixed(2)} ${currency}`;
            showChange(row.changeLabel, change);
            showChange(row.extendedHoursLabel, extendedHoursChange(chart, row));
            row.timeLabel.text = time;
        } catch {
            if (request.is_cancelled())
                return;
            row.priceLabel.text = 'Unavailable';
            showChange(row.changeLabel, null);
            showChange(row.extendedHoursLabel, extendedHoursChange(null, row));
            row.timeLabel.text = '—';
        }
    }
}
