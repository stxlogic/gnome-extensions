import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

export default class WeatherTracker extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._session = new Soup.Session({timeout: 12, user_agent: 'WeatherTracker@local/1'});
        this._widget = new St.BoxLayout({
            reactive: true,
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._table = new St.BoxLayout({style: 'spacing: 22px;'});
        this._widget.add_child(this._table);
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
            else if (key === 'units')
                this._rows.forEach(row => this._render(row));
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
        this._widget = this._table = this._status = this._rows = null;
        this._session = this._settings = null;
    }

    _configure() {
        this._stop();
        this._table.destroy_all_children();
        const zips = this._settings.get_string('zip-codes')
            .split(',').map(zip => zip.trim()).filter(zip => zip);
        const columns = ['Location', 'Temp', 'Conditions', 'Humidity', 'Wind', 'Observed'].map(title => {
            const column = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style: 'spacing: 9px;',
            });
            column.add_child(new St.Label({text: title, style: 'font-weight: bold;'}));
            this._table.add_child(column);
            return column;
        });
        this._rows = [...new Set(zips)].slice(0, 12).map(zip => {
            const [location, temp, conditions, humidity, wind, observed] = columns.map((column, index) => {
                const cell = new St.Label({
                    text: index === 0 ? zip : '—',
                    x_align: index === 0 ? Clutter.ActorAlign.START : Clutter.ActorAlign.END,
                });
                column.add_child(cell);
                return cell;
            });
            return {zip, location, temp, conditions, humidity, wind, observed};
        });
        this._table.visible = this._rows.length > 0;
        this._status.text = 'Add ZIP codes in Preferences';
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
        await Promise.all(this._rows.map(row => this._weather(row, request)));
        if (request.is_cancelled())
            return;
        this._request = null;
        const time = GLib.DateTime.new_now_local().format('%H:%M');
        this._status.text = `Checked ${time}`;
    }

    async _json(url, request) {
        const message = Soup.Message.new('GET', url);
        const bytes = await this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, request);
        if (request.is_cancelled() || message.status_code !== 200)
            throw new Error('Request failed');
        return JSON.parse(new TextDecoder().decode(bytes.get_data()));
    }

    async _weather(row, request) {
        if (!/^\d{5}$/.test(row.zip)) {
            row.conditions.text = 'Invalid ZIP';
            return;
        }
        const api = 'https://api.weather.gov';
        try {
            if (!row.place) {
                const result = await this._json(`https://api.zippopotam.us/us/${row.zip}`, request);
                row.place = result.places[0];
                row.location.text = `${row.place['place name']}, ${row.place['state abbreviation']} ${row.zip}`;
            }
            if (!row.stations) {
                const {latitude, longitude} = row.place;
                const point = await this._json(`${api}/points/${latitude},${longitude}`, request);
                const stations = await this._json(point.properties.observationStations, request);
                row.stations = stations.features.slice(0, 3).map(s => s.properties.stationIdentifier);
            }
            for (const id of row.stations) {
                if (request.is_cancelled())
                    return;
                try {
                    const result = await this._json(`${api}/stations/${id}/observations/latest`, request);
                    const data = result.properties;
                    if (!Number.isFinite(data.temperature?.value) ||
                        !(Date.parse(data.timestamp) >= Date.now() - 3 * 3600000))
                        continue;
                    row.data = data;
                    this._render(row);
                    return;
                } catch {
                    // Try the next station.
                }
            }
            row.stations = null;
        } catch {
            // Retry location or station discovery on the next refresh.
        }
        if (!request.is_cancelled()) {
            row.data = null;
            row.temp.text = row.humidity.text = row.wind.text = row.observed.text = '—';
            row.conditions.text = 'Unavailable';
        }
    }

    _render(row) {
        const data = row.data;
        if (!data)
            return;
        const metric = this._settings.get_uint('units') === 1;
        const c = data.temperature.value;
        row.temp.text = metric ? `${Math.round(c)}°C` : `${Math.round(c * 1.8 + 32)}°F`;
        row.conditions.text = data.textDescription || '—';
        const humidity = data.relativeHumidity?.value;
        row.humidity.text = Number.isFinite(humidity) ? `${Math.round(humidity)}%` : '—';
        const speed = data.windSpeed?.value;
        const degrees = data.windDirection?.value;
        const direction = Number.isFinite(degrees)
            ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8] + ' ' : '';
        row.wind.text = Number.isFinite(speed)
            ? direction + (metric ? `${Math.round(speed)} km/h` : `${Math.round(speed / 1.609344)} mph`) : '—';
        row.observed.text = GLib.DateTime.new_from_unix_local(Date.parse(data.timestamp) / 1000).format('%H:%M');
    }
}
