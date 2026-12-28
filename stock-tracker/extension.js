import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

function showChange(label, change) {
    const arrow = change > 0 ? '▲' : change < 0 ? '▼' : '•';
    label.text = Number.isFinite(change) ? `${arrow} ${Math.abs(change).toFixed(2)}%` : '—';
    label.style = change > 0 ? 'color: #57e389;' : change < 0 ? 'color: #ff7b63;' : null;
}

function afterHoursChange(chart) {
    const {regularMarketPrice, regularMarketTime, currentTradingPeriod} = chart.meta;
    const post = currentTradingPeriod?.post;
    const closes = chart.indicators?.quote?.[0]?.close;
    if (!post || !closes || regularMarketPrice <= 0 ||
        !(regularMarketTime >= currentTradingPeriod.regular?.start && regularMarketTime <= post.start))
        return null;

    for (let i = (chart.timestamp?.length ?? 0) - 1; i >= 0; i--) {
        const time = chart.timestamp[i];
        if (time >= post.start && time < post.end && Number.isFinite(closes[i]))
            return (closes[i] / regularMarketPrice - 1) * 100;
    }
    return null;
}

export default class StockTracker extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._session = new Soup.Session({timeout: 12, user_agent: 'Mozilla/5.0 StockTracker/1'});
        this._widget = new St.BoxLayout({
            reactive: true,
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._quotes = new St.BoxLayout({style: 'spacing: 22px;'});
        this._widget.add_child(this._quotes);
        this._status = new St.Label();
        this._widget.add_child(this._status);
        const refresh = new St.Button({
            label: 'Refresh now', can_focus: true, x_align: Clutter.ActorAlign.START,
            style: 'color: white; font-weight: bold;',
        });
        refresh.connect('clicked', () => this._refresh());
        this._widget.add_child(refresh);

        this._menu = new PopupMenu.PopupMenu(Main.layoutManager.dummyCursor, 0, St.Side.TOP);
        this._menu.addAction('Preferences…', () => this.openPreferences());
        Main.layoutManager.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        new PopupMenu.PopupMenuManager(this._widget).addMenu(this._menu);

        // Keep the widget on the wallpaper layer when Mutter restacks windows.
        Main.layoutManager._backgroundGroup.add_child(this._widget);
        this._restorePosition();
        Main.layoutManager.connectObject('monitors-changed', () => this._restorePosition(), this._widget);
        this._widget.connect('notify::allocation', () => {
            if (!this._grab)
                this._restorePosition();
        });
        this._widget.connect('button-press-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                const [x, y] = event.get_coords();
                Main.layoutManager.setDummyCursorGeometry(x, y, 0, 0);
                this._menu.open();
                return Clutter.EVENT_STOP;
            }
            if (event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._offset = [x - this._widget.x, y - this._widget.y];
            this._grab = global.stage.grab(this._widget);
            return Clutter.EVENT_STOP;
        });
        this._widget.connect('motion-event', (_actor, event) => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._move(x - this._offset[0], y - this._offset[1]);
            return Clutter.EVENT_STOP;
        });
        this._widget.connect('button-release-event', (_actor, event) => {
            if (event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;
            if (this._grab) {
                this._savePosition();
                this._grab.dismiss();
            }
            this._grab = null;
            return Clutter.EVENT_STOP;
        });
        this._changed = this._settings.connect('changed', (_settings, key) => {
            if (key === 'transparency')
                this._updateBackground();
            else if (key !== 'position')
                this._configure();
        });
        this._updateBackground();
        this._configure();
    }

    _updateBackground() {
        const alpha = 1 - this._settings.get_int('transparency') / 100;
        this._widget.style = `background-color: rgba(0, 0, 0, ${alpha.toFixed(2)});
            border-radius: 14px; padding: 18px; spacing: 14px;
            color: white; text-shadow: 0 1px 4px black;`;
    }

    _savePosition() {
        const {x, y} = this._widget;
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
        this._widget.set_position(
            Math.max(area.x, Math.min(x, area.x + area.width - this._widget.width)),
            Math.max(area.y, Math.min(y, area.y + area.height - this._widget.height)));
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
        this._session.abort();
        this._grab?.dismiss();
        this._grab = null;
        this._menu.destroy();
        this._menu = null;
        this._widget.destroy();
        this._widget = this._quotes = this._status = this._rows = null;
        this._session = this._settings = null;
    }

    _configure() {
        this._stop();
        this._quotes.destroy_all_children();
        const symbols = this._settings.get_string('symbols').toUpperCase()
            .split(/[,\s]+/).filter(s => /^[A-Z0-9^][A-Z0-9.=^-]{0,19}$/.test(s));
        const columns = ['Symbol', 'Price', 'Day', 'After hours', 'Quote time'].map(title => {
            const column = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style: 'spacing: 9px;',
            });
            column.add_child(new St.Label({text: title, style: 'font-weight: bold;'}));
            this._quotes.add_child(column);
            return column;
        });
        this._rows = [...new Set(symbols)].slice(0, 12).map(symbol => {
            const [, priceLabel, changeLabel, afterHoursLabel, timeLabel] = columns.map((column, index) => {
                const cell = new St.Label({
                    text: index === 0 ? symbol : '—',
                    x_align: index === 0 ? Clutter.ActorAlign.START : Clutter.ActorAlign.END,
                });
                column.add_child(cell);
                return cell;
            });
            return {symbol, priceLabel, changeLabel, afterHoursLabel, timeLabel};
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
        const time = GLib.DateTime.new_now_local().format('%H:%M');
        this._status.text = `Checked ${time} · Quotes may be delayed`;
    }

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
            if (!Number.isFinite(price) || !Number.isFinite(close) || close <= 0)
                throw new Error('Invalid quote');
            const change = (price / close - 1) * 100;
            const time = GLib.DateTime.new_from_unix_local(regularMarketTime).format('%b %d %H:%M');
            row.priceLabel.text = `${price.toFixed(2)} ${currency}`;
            showChange(row.changeLabel, change);
            showChange(row.afterHoursLabel, afterHoursChange(chart));
            row.timeLabel.text = time;
        } catch {
            if (request.is_cancelled())
                return;
            row.priceLabel.text = 'Unavailable';
            showChange(row.changeLabel, null);
            showChange(row.afterHoursLabel, null);
            row.timeLabel.text = '—';
        }
    }
}
