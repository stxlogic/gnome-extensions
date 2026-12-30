// SPDX-License-Identifier: GPL-2.0-or-later
import Pango from 'gi://Pango';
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

const conditions = {
    skc: 'Clear', few: 'Few clouds', sct: 'Partly cloudy', bkn: 'Mostly cloudy',
    ovc: 'Overcast', snow: 'Snow', rain_snow: 'Rain and snow', rain: 'Rain',
    rain_showers: 'Showers', rain_showers_hi: 'Scattered showers', fzra: 'Freezing rain',
    sleet: 'Sleet', tsra: 'Thunderstorms', tsra_sct: 'Scattered thunderstorms',
    tsra_hi: 'Isolated thunderstorms', fog: 'Fog', haze: 'Haze', smoke: 'Smoke',
    tornado: 'Tornado', blizzard: 'Blizzard', dust: 'Dust', hot: 'Hot', cold: 'Cold',
};

// Open-Meteo returns full state names. Keep ZIP labels compact in the location column.
const stateCodes = {
    Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA',
    Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC',
    Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN',
    Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD',
    Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO',
    Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
    'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND',
    Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI',
    'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT',
    Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV',
    Wisconsin: 'WI', Wyoming: 'WY',
};

/**
 * Prefers observation text and falls back to the condition encoded in the NWS icon URL.
 * @param {?object} data Current observation, if available.
 * @returns {string} The condition description or an empty string.
 */
function description(data) {
    const code = data?.icon?.match(/\/(?:day|night)\/([a-z_]+)/)?.[1];
    return data?.textDescription?.trim() || conditions[code?.replace(/^wind_/, '')] || '';
}

/**
 * Chooses a symbolic icon from the condition and time of day.
 * @param {?object} data Observation or forecast period.
 * @returns {string} A GNOME icon name, with a question mark for unknown conditions.
 */
function weatherIcon(data) {
    const text = data?.shortForecast || description(data);
    const night = data?.isDaytime === false || data?.icon?.includes('/night/');
    let name;
    if (/tornado/i.test(text))
        name = 'tornado';
    else if (/thunder|storm/i.test(text))
        name = 'storm';
    else if (/snow|ice|freezing|sleet|blizzard|flurr/i.test(text))
        name = 'snow';
    else if (/rain|shower|drizzle/i.test(text))
        name = 'showers';
    else if (/fog|mist|haze|smoke|dust/i.test(text))
        name = 'fog';
    else if (/partly|few|scattered|mostly sunny|mostly clear/i.test(text))
        name = night ? 'few-clouds-night' : 'few-clouds';
    else if (/cloud|overcast/i.test(text))
        name = 'overcast';
    else if (/sun|clear|fair|hot/i.test(text))
        name = night ? 'clear-night' : 'clear';
    else if (/wind|breez/i.test(text))
        name = 'windy';
    else
        return 'dialog-question-symbolic';
    return 'weather-' + name + '-symbolic';
}

/**
 * Rounds a wind bearing to the nearest of eight compass points.
 * @param {number} degrees Wind direction in degrees clockwise from north.
 * @returns {string} The abbreviated direction or an empty string for missing data.
 */
function compass(degrees) {
    return Number.isFinite(degrees)
        ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8] : '';
}

/**
 * Translates an Open-Meteo weather code into a short description.
 * @param {number} code Numeric weather code.
 * @returns {string} The condition label or an empty string for missing data.
 */
function meteoCondition(code) {
    if (!Number.isFinite(code))
        return '';
    if (code <= 3)
        return ['Clear', 'Mostly clear', 'Partly cloudy', 'Overcast'][code];
    if (code <= 48)
        return 'Fog';
    if (code <= 55)
        return 'Drizzle';
    if (code <= 57 || code === 66 || code === 67)
        return 'Freezing rain';
    if (code <= 65)
        return 'Rain';
    if (code <= 77 || code === 85 || code === 86)
        return 'Snow';
    return code <= 82 ? 'Rain showers' : 'Thunderstorms';
}

/**
 * Converts Open-Meteo arrays to the period format used by the NWS views. Observation time is UTC
 * and forecast dates stay local to the city.
 * @param {object} response Combined Open-Meteo response.
 * @param {object} response.current Current conditions.
 * @param {object} response.hourly Hourly forecast arrays.
 * @param {object} response.daily Daily forecast arrays.
 * @param {number} response.utc_offset_seconds Local offset from UTC in seconds.
 * @returns {{{data:?object,hourly:object[],daily:object[]}}} Current conditions and forecast periods.
 */
function meteoData({current, hourly, daily, utc_offset_seconds}) {
    const data = Number.isFinite(current.temperature_2m) ? {
        provider: 'Open-Meteo',
        textDescription: meteoCondition(current.weather_code),
        isDaytime: !!current.is_day,
        timestamp: new Date(Date.parse(current.time + 'Z') - utc_offset_seconds * 1000).toISOString(),
        temperature: {value: current.temperature_2m},
        relativeHumidity: {value: current.relative_humidity_2m},
        windSpeed: {value: current.wind_speed_10m},
        windDirection: {value: current.wind_direction_10m},
    } : null;
    const hours = hourly.time.map((startTime, i) => ({
        startTime, isDaytime: !!hourly.is_day[i],
        shortForecast: meteoCondition(hourly.weather_code[i]),
        temperature: hourly.temperature_2m[i], temperatureUnit: 'C',
        relativeHumidity: {value: hourly.relative_humidity_2m[i]},
        probabilityOfPrecipitation: {value: hourly.precipitation_probability[i]},
        windKmh: hourly.wind_speed_10m[i], windDirection: compass(hourly.wind_direction_10m[i]),
    }));
    const days = daily.time.flatMap((startTime, i) => {
        const day = {
            startTime, isDaytime: true, shortForecast: meteoCondition(daily.weather_code[i]),
            temperature: daily.temperature_2m_max[i], temperatureUnit: 'C',
            probabilityOfPrecipitation: {value: daily.precipitation_probability_max[i]},
            windKmh: daily.wind_speed_10m_max[i], windDirection: compass(daily.wind_direction_10m_dominant[i]),
        };
        return [day, {...day, isDaytime: false, temperature: daily.temperature_2m_min[i]}];
    });
    return {data, hourly: hours.filter(h => h.startTime >= current.time.slice(0, 13)), daily: days};
}

/**
 * Formats direction and speed, including NWS speed ranges.
 * @param {object} period Forecast period from either provider.
 * @param {boolean} metric Whether to display kilometers per hour.
 * @returns {string} Formatted wind or a dash when speed is unavailable.
 */
function forecastWind(period, metric) {
    if (Number.isFinite(period.windKmh)) {
        const speed = metric ? Math.round(period.windKmh) + ' km/h' : Math.round(period.windKmh / 1.609344) + ' mph';
        return [period.windDirection, speed].filter(Boolean).join(' ');
    }
    let speed = period.windSpeed;
    if (!speed)
        return '—';
    if (metric && speed.endsWith(' mph'))
        speed = speed.replace(/\d+(?:\.\d+)?/g, n => Math.round(Number(n) * 1.609344)).replace(' mph', ' km/h');
    return [period.windDirection, speed.replace(' to ', '–')].filter(Boolean).join(' ');
}

/**
 * Summarizes available hourly humidity readings for a forecast row.
 * @param {object[]} hours Periods covering the displayed hour or day.
 * @returns {string} A percentage, a percentage range or a dash when no readings exist.
 */
function forecastHumidity(hours) {
    const values = hours.map(p => p.relativeHumidity?.value).filter(Number.isFinite).map(Math.round);
    if (!values.length)
        return '—';
    const low = Math.min(...values);
    const high = Math.max(...values);
    return low === high ? low + '%' : low + '–' + high + '%';
}

/**
 * Groups periods by the location’s calendar date so the desktop time zone cannot shift them into
 * another day.
 * @param {object[]} periods Forecast periods in chronological order.
 * @param {boolean} daily Whether to group day and night periods by date.
 * @returns {object[]} Labeled rows for up to seven days or 24 hours.
 */
function forecastRows(periods, daily) {
    if (!daily)
        return periods.slice(0, 24).map(p => {
            const hour = Number(p.startTime.slice(11, 13));
            return {label: (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM'), periods: [p]};
        });

    const days = new Map();
    for (const p of periods) {
        const date = p.startTime.slice(0, 10);
        if (!days.has(date)) {
            const label = new Date(date).toLocaleDateString('en-US', {weekday: 'short', timeZone: 'UTC'});
            days.set(date, {label, periods: []});
        }
        days.get(date).periods.push(p);
    }
    return [...days.values()].slice(0, 7);
}

// Shell can create overlapping instances when several extensions start together.
let activeTracker;

export default class WeatherTracker extends Extension {
    /**
     * Builds the widget, connects settings and starts updates for the configured sources.
     */
    enable() {
        activeTracker?.disable();
        activeTracker = this;
        this._settings = this.getSettings();
        this._session = new Soup.Session({timeout: 12, user_agent: 'WeatherTracker@stxlogic.com/1'});
        Gio._promisify(this._session, 'send_and_read_async');
        this._widget = new St.BoxLayout({
            reactive: true,
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._widget.style = 'spacing: 10px; width: 720px;';
        this._graphic = new St.Icon({icon_size: 80, x_align: Clutter.ActorAlign.START});
        const header = new St.BoxLayout({style: 'spacing: 12px;'});
        header.add_child(this._graphic);
        header.add_child(new St.Label({text: 'Weather', y_align: Clutter.ActorAlign.CENTER,
            style: 'font-weight: bold; font-size: 1.4em;'}));
        this._status = new St.Label({x_expand: true, x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER, opacity: 210, style: 'font-size: 0.9em;'});
        header.add_child(this._status);
        const refresh = new St.Button({
            child: new St.Icon({icon_name: 'view-refresh-symbolic', icon_size: 18}),
            accessible_name: 'Refresh', can_focus: true, track_hover: true,
            y_align: Clutter.ActorAlign.CENTER, style_class: 'weather-tracker-refresh',
        });
        refresh.connect('clicked', () => this._refresh());
        header.add_child(refresh);
        this._widget.add_child(header);

        /**
         * Adds a vertically scrolling list to the widget.
         * @param {string} style Inline sizing rules for the scroll view.
         * @returns {St.Widget[]} The content box followed by its scroll view.
         */
        const addList = style => {
            const list = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
            const scroll = new St.ScrollView({style_class: 'weather-scroll', overlay_scrollbars: false, style});
            scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
            scroll.set_child(list);
            this._widget.add_child(scroll);
            return [list, scroll];
        };
        [this._alerts, this._alertScroll] = addList('max-height: 120px;');
        [this._table, this._locations] = addList('max-height: 190px;');
        this._tabBar = new St.BoxLayout({style: 'spacing: 6px;'});
        this._widget.add_child(this._tabBar);
        this._daily = false;
        this._tabs = ['Hourly', '7 Day'].map((label, index) => {
            const tab = new St.Button({label, can_focus: true, x_expand: true, style_class: 'weather-tab'});
            tab.connect('clicked', () => {
                this._daily = index === 1;
                this._showForecast();
            });
            this._tabBar.add_child(tab);
            return tab;
        });
        [this._forecast, this._scroll] = addList('height: 224px;');
        this._provider = new St.Label({style: 'font-size: 0.85em;'});
        const sources = new St.BoxLayout({style: 'spacing: 12px;'});
        sources.add_child(this._provider);
        this._credit = new St.Button({label: 'Weather by Open-Meteo ↗', can_focus: true,
            style_class: 'weather-source', style: 'font-size: 0.85em;'});
        this._credit.connectObject('clicked', () => {
            this._indicator?.menu.close();
            Gio.AppInfo.launch_default_for_uri('https://open-meteo.com/', global.create_app_launch_context(0, -1));
        }, this._widget);
        sources.add_child(this._credit);
        this._widget.add_child(sources);

        this._changed = this._settings.connect('changed', (_settings, key) => {
            if (key === 'panel' || key === 'panel-position')
                this._setDisplay();
            else if (key === 'transparency')
                this._updateBackground();
            else if (key === 'units') {
                this._rows.forEach(row => this._render(row));
                this._showForecast();
            } else if (key === 'selected-zip')
                this._select();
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
        this._panelIcon?.destroy();
        this._panelTemp?.destroy();
        this._indicator?.destroy();
        this._indicator = null;
        this._panelTemp = null;
        this._panelIcon = null;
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
            if (event.get_button() !== 1 || source instanceof St.Button ||
                [this._locations, this._alertScroll, this._scroll].some(scroll => scroll.contains(source)))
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
        this._indicator = new PanelMenu.Button(0.5, 'Weather Tracker');
        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        this._panelIcon = new St.Icon({style_class: 'system-status-icon'});
        this._panelTemp = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._panelIcon);
        box.add_child(this._panelTemp);
        this._indicator.add_child(box);
        this._indicator.menu.addAction('Preferences…', () => this.openPreferences());
        const side = ['left', 'center', 'right'][this._settings.get_uint('panel-position')];
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, side);
        this._addTooltip(this._indicator);
        this._showGraphic();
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
        this._widget.style_class = dark ? null : 'weather-light';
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
     * Cancels observation and forecast requests and removes the refresh timer.
     */
    _stop() {
        this._details?.cancel();
        this._details = null;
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
        this._credit.destroy();
        this._provider.destroy();
        this._tabBar.destroy();
        this._status.destroy();
        this._graphic.destroy();
        this._widget.destroy();
        this._appearance = null;
        this._widget = null;
        this._table = null;
        this._status = null;
        this._rows = null;
        this._selected = null;
        this._credit = null;
        this._provider = null;
        this._locations = null;
        this._alertScroll = null;
        this._forecast = null;
        this._tabBar = null;
        this._tabs = null;
        this._scroll = null;
        this._alerts = null;
        this._graphic = null;
        this._session = null;
        this._settings = null;
    }

    /**
     * Restores the selected location or falls back to the first row and loads its details.
     */
    _select() {
        const zip = this._settings.get_string('selected-zip');
        this._selected = this._rows.find(row => row.zip === zip) ?? this._rows[0];
        for (const row of this._rows)
            row.button.checked = row === this._selected;
        this._showGraphic();
        this._showAlerts();
        this._showForecast();
        if (this._selected?.place && this._details)
            this._loadDetails(this._selected);
    }

    /**
     * Updates the widget and panel icons and the panel temperature for the selected location.
     */
    _showGraphic() {
        this._showProvider();
        const row = this._selected;
        this._graphic.visible = !!row;
        this._graphic.icon_name = weatherIcon(description(row?.data) ? row.data : row?.hourly?.[0]);
        if (this._panelIcon) {
            this._panelIcon.icon_name = this._graphic.icon_name;
            this._panelTemp.text = row?.temp.text ?? '';
        }
    }

    /**
     * Resolves a US ZIP code or city and updates the location label.
     * @param {object} row Location input and its display label.
     * @param {Gio.Cancellable} request Cancellation token for the location lookup.
     * @returns {Promise<object>} The matching place with coordinates and an NWS coverage flag.
     */
    async _locate(row, request) {
        const zip = /^\d{5}$/.test(row.zip);
        const [name, country, extra] = row.zip.split(':').map(s => s.trim());
        const code = zip ? 'US' : country?.toUpperCase();
        if (extra !== undefined || !name || (code && !/^[A-Z]{2}$/.test(code)) || (!zip && /^\d+$/.test(name)))
            throw new Error('Invalid location');
        const url = 'https://geocoding-api.open-meteo.com/v1/search?count=1&name=' +
            encodeURIComponent(name) + (code ? '&countryCode=' + code : '');
        const place = (await this._json(url, request)).results?.[0];
        if (!place || (code && place.country_code !== code) || (zip && !place.postcodes?.includes(name)))
            throw new Error('Location not found');
        row.location.text = zip
            ? `${place.name}, ${stateCodes[place.admin1] ?? place.admin1 ?? 'US'} ${name}`
            : [place.name, place.admin1, place.country_code].filter(Boolean).join(', ');
        const nws = ['US', 'PR', 'VI', 'GU', 'AS', 'MP', 'UM'].includes(place.country_code);
        return {...place, nws};
    }

    /**
     * Shares one Open-Meteo promise per location across current conditions and both forecast
     * tabs for ten minutes.
     * @param {object} row A resolved location and its cached forecast state.
     * @returns {Promise<?object>} Normalized weather data, or null if the request fails.
     */
    _meteo(row) {
        if (row.meteo && Date.now() < row.expires)
            return row.meteo;
        const {latitude, longitude} = row.place;
        const fields = 'temperature_2m,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m';
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
            `&timezone=auto&current=${fields}&hourly=${fields},precipitation_probability` +
            '&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,' +
            'wind_speed_10m_max,wind_direction_10m_dominant';
        const request = this._details;
        row.expires = Date.now() + 600000;
        row.pending = true;
        row.meteo = this._json(url, request).then(meteoData).catch(() => {
            if (!request.is_cancelled())
                row.expires = 0;
            return null;
        }).finally(() => {
            if (!request.is_cancelled())
                row.pending = false;
        });
        return row.meteo;
    }

    /**
     * Starts missing forecast and alert requests for a location. Forecasts can fall back to
     * Open-Meteo independently.
     * @param {object} row Location and its current forecast state.
     * @param {boolean} [hourlyOnly=false] Only request hourly data to fill gaps in current conditions.
     */
    _loadDetails(row, hourlyOnly = false) {
        const {latitude, longitude} = row.place;
        const request = this._details;

        /**
         * Loads one detail field. Undefined means unrequested, null means pending and false
         * means unavailable.
         * @param {string} key The hourly, daily or alerts field.
         * @param {string} [url] NWS endpoint when available.
         * @returns {Promise<void>} Resolves after handling the field or skipping an existing request.
         */
        const fetch = async (key, url) => {
            if (row[key] !== undefined)
                return;
            row[key] = null;
            try {
                const result = await this._nwsJson(url, request);
                if (request.is_cancelled())
                    return;
                const values = key === 'alerts' ? result.features : result.properties.periods;
                if (!Array.isArray(values) || (key !== 'alerts' && !values.length))
                    throw new Error('Missing data');
                row[key] = values;
            } catch {
                if (request.is_cancelled())
                    return;
                const fallback = key !== 'alerts' && await this._meteo(row);
                if (request.is_cancelled())
                    return;
                row[key] = fallback?.[key] || false;
                if (fallback)
                    row.meteoForecasts.add(key);
            }
            if (request.is_cancelled())
                return;
            if (key === 'hourly')
                this._render(row);
            if (row !== this._selected)
                return;
            if (key === 'alerts')
                this._showAlerts();
            else if (key === 'hourly' || this._daily)
                this._showForecast(key === 'hourly' && this._daily);
        };
        const ready = row.point || !row.place.nws || row.pointFailed;
        if (ready)
            fetch('hourly', row.point?.forecastHourly);
        if (hourlyOnly)
            return;
        if (row.place.nws)
            fetch('alerts', 'https://api.weather.gov/alerts/active?point=' + latitude + ',' + longitude);
        if (ready)
            fetch('daily', row.point?.forecast);
    }

    /**
     * Builds expandable alerts or a coverage notice for the selected location.
     */
    _showAlerts() {
        this._alerts.destroy_all_children();
        const international = this._selected?.place?.nws === false;
        const alerts = international ? false : this._selected?.alerts;
        this._alertScroll.vadjustment.value = 0;
        this._alertScroll.visible = alerts === false || !!alerts?.length;
        if (alerts === false) {
            this._alerts.add_child(new St.Label({text: international ? 'Alerts not supported for this location' : 'Alert check unavailable'}));
            return;
        }
        for (const {properties: alert} of alerts || []) {
            const button = new St.Button({
                label: '⚠  ' + (alert.headline || alert.event), can_focus: true, toggle_mode: true,
                style_class: 'weather-warning', style: 'font-weight: bold; padding: 4px;',
            });
            const detail = new St.Label({text: [alert.description, alert.instruction].filter(Boolean).join('\n')});
            detail.clutter_text.line_wrap = true;
            detail.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            detail.clutter_text.single_line_mode = false;
            detail.visible = false;
            button.connect('clicked', () => detail.visible = button.checked);
            this._alerts.add_child(button);
            this._alerts.add_child(detail);
        }
    }

    /**
     * Identifies the providers for current conditions and the visible forecast tab and updates
     * attribution.
     */
    _showProvider() {
        const row = this._selected;
        this._credit.visible = this._rows?.some(r => r.data?.provider || r.meteoForecasts.size || r.place?.country_code) ?? false;
        if (!row) {
            this._provider.text = '';
            return;
        }
        const key = this._daily ? 'daily' : 'hourly';
        const current = row.data ? row.data.provider || 'NWS' : '—';
        const forecast = row[key]?.length ? (row.meteoForecasts.has(key) ? 'Open-Meteo' : 'NWS') : '—';
        this._provider.text = `Current: ${current}    Forecast: ${forecast}`;
    }

    /**
     * Builds the hourly or daily forecast table for the selected location.
     * @param {boolean} [keepScroll=false] Preserve the scroll offset when additional data arrives.
     */
    _showForecast(keepScroll = false) {
        this._showProvider();
        this._forecast.destroy_all_children();
        if (!keepScroll)
            this._scroll.vadjustment.value = 0;
        this._tabs.forEach((tab, index) => {
            tab.checked = index === Number(this._daily);
        });
        this._tabBar.visible = this._scroll.visible = !!this._selected;
        if (!this._selected)
            return;
        const periods = this._daily ? this._selected.daily : this._selected.hourly;
        if (!periods?.length) {
            this._forecast.add_child(new St.Label({
                text: periods == null ? 'Loading forecast…' : 'Forecast unavailable',
            }));
            return;
        }
        const metric = this._settings.get_uint('units') === 1;

        /**
         * Converts a period’s temperature to the selected units.
         * @param {object} [p] Day, night or hourly forecast period.
         * @returns {string} Rounded temperature with a degree sign, or a dash if unavailable.
         */
        const temperature = p => {
            if (!Number.isFinite(p?.temperature))
                return '—';
            let value = p.temperature;
            if (metric && p.temperatureUnit === 'F')
                value = (value - 32) / 1.8;
            if (!metric && p.temperatureUnit === 'C')
                value = value * 1.8 + 32;
            return Math.round(value) + '°';
        };

        /**
         * Appends a forecast row with an icon or reserves the icon space for a header.
         * @param {string[]} values Column labels in display order.
         * @param {object} [period] Forecast period for the row icon, omitted for headers.
         */
        const addLine = (values, period) => {
            const line = new St.BoxLayout({style: 'spacing: 8px; padding: 4px 12px;' +
                (period ? '' : ' font-weight: bold;')});
            values.forEach((text, i) => {
                const width = [58, 94, 0, 74, 92, 154][i];
                line.add_child(new St.Label({text, x_expand: !width, style: width ? 'width: ' + width + 'px;' : ''}));
                if (i === 0)
                    line.add_child(period ? new St.Icon({icon_name: weatherIcon(period), icon_size: 20})
                        : new St.Widget({style: 'width: 20px;'}));
            });
            this._forecast.add_child(line);
        };
        addLine([this._daily ? 'Day' : 'Hour', 'Temp', 'Conditions', 'Precip', 'Humidity', 'Wind']);
        for (const entry of forecastRows(periods, this._daily)) {
            const day = entry.periods.find(p => p.isDaytime);
            const night = entry.periods.find(p => !p.isDaytime);
            const p = day ?? night;
            const temp = this._daily ? temperature(day) + ' / ' + temperature(night) : temperature(p);
            const chances = entry.periods.map(item => item.probabilityOfPrecipitation?.value).filter(Number.isFinite);
            const hours = this._daily
                ? (this._selected.hourly || []).filter(h => h.startTime.startsWith(p.startTime.slice(0, 10)))
                : entry.periods;
            addLine([entry.label, temp, p.shortForecast || '—', chances.length ? Math.max(...chances) + '%' : '—',
                forecastHumidity(hours), forecastWind(p, metric)], p);
        }
    }

    /**
     * Rebuilds the location table, restores the selection and restarts weather polling.
     */
    _configure() {
        this._stop();
        this._table.destroy_all_children();
        const zips = this._settings.get_string('zip-codes')
            .split(',').map(zip => zip.trim()).filter(zip => zip);

        /**
         * Aligns location and observation cells with the table header.
         * @param {string[]} values Initial label text for each column.
         * @returns {{{line:St.BoxLayout,cells:St.Label[]}}} Row container and labels for later updates.
         */
        const makeLine = values => {
            const line = new St.BoxLayout({style: 'spacing: 8px; padding: 4px 6px;'});
            const cells = values.map((text, i) => {
                const cell = new St.Label({text, style: 'width: ' + [196, 58, 152, 78, 102, 76][i] + 'px;'});
                if (i)
                    cell.clutter_text.line_alignment = Pango.Alignment.RIGHT;
                line.add_child(cell);
                return cell;
            });
            return {line, cells};
        };
        const header = makeLine(['Location', 'Temp', 'Conditions', 'Humidity', 'Wind', 'As of']);
        header.line.set_style(header.line.style + ' font-weight: bold;');
        this._table.add_child(header.line);
        this._rows = [...new Set(zips)].slice(0, 12).map(zip => {
            const {line, cells} = makeLine([zip, '—', '—', '—', '—', '—']);
            const [location, temp, conditions, humidity, wind, observed] = cells;
            const button = new St.Button({
                child: line, can_focus: true, style_class: 'weather-location', accessible_name: zip,
            });
            button.connect('key-focus-in', () => {
                const adjustment = this._locations.vadjustment;
                if (button.y < adjustment.value)
                    adjustment.value = button.y;
                else if (button.y + button.height > adjustment.value + adjustment.page_size)
                    adjustment.value = button.y + button.height - adjustment.page_size;
            });
            button.connect('clicked', () => this._settings.set_string('selected-zip', zip));
            this._table.add_child(button);
            return {zip, meteoForecasts: new Set(), button, location, temp, conditions, humidity, wind, observed};
        });
        this._select();
        this._locations.visible = this._rows.length > 0;
        this._status.text = 'Add locations in Preferences';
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
     * Starts a new observation batch and cancels detail requests from the previous refresh.
     * @returns {Promise<void>} Resolves after the batch finishes or when no refresh is needed.
     */
    async _refresh() {
        if (this._request || !this._rows.length)
            return;
        const request = new Gio.Cancellable();
        this._details?.cancel();
        this._details = new Gio.Cancellable();
        this._request = request;
        this._status.text = 'Refreshing…';
        await Promise.all(this._rows.map(row => this._weather(row, request)));
        if (request.is_cancelled())
            return;
        this._request = null;
        const time = GLib.DateTime.new_now_local().format('%H:%M:%S');
        this._showProvider();
        this._status.text = `Checked ${time}`;
    }

    /**
     * Checks links supplied by the NWS points response before requesting data.
     * @param {string} url Station list, forecast or alert endpoint.
     * @param {Gio.Cancellable} request Cancellation token for this request.
     * @returns {Promise<object>} The decoded NWS response.
     * @throws {Error} The URL is missing or outside the NWS HTTPS origin.
     */
    async _nwsJson(url, request) {
        if (typeof url !== 'string' || !url.startsWith('https://api.weather.gov/'))
            throw new Error('Invalid NWS URL');
        return this._json(url, request);
    }

    /**
     * Fetches provider JSON and honors the Open-Meteo retry delay after rate limiting.
     * @param {string} url Provider endpoint.
     * @param {Gio.Cancellable} request Cancellation token for this request.
     * @returns {Promise<object>} The decoded response.
     */
    async _json(url, request) {
        const meteo = url.startsWith('https://api.open-meteo.com/') || url.startsWith('https://geocoding-api.open-meteo.com/');
        if (meteo && Date.now() < this._retryAfter)
            throw new Error('Rate limited');
        const message = Soup.Message.new('GET', url);
        const bytes = await this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, request);
        if (meteo && message.status_code === 429) {
            const delay = Number(message.get_response_headers().get_one('Retry-After'));
            this._retryAfter = Date.now() + (delay > 0 ? delay : 600) * 1000;
        }
        if (request.is_cancelled() || message.status_code !== 200)
            throw new Error('Request failed');
        return JSON.parse(new TextDecoder().decode(bytes.get_data()));
    }

    /**
     * Tries nearby stations before falling back to model data and updates one location.
     * @param {object} row Location state and display labels.
     * @param {Gio.Cancellable} request Cancellation token for the observation batch.
     * @returns {Promise<void>} Resolves after updating the row or cancelling the request.
     */
    async _weather(row, request) {
        row.hourly = row.daily = row.alerts = undefined;
        row.meteoForecasts = new Set();
        row.pointFailed = false;
        if (row.pending)
            row.meteo = null;
        if (row === this._selected) {
            this._showForecast();
            this._showAlerts();
        }
        let reading = null;
        try {
            if (!row.place)
                row.place = await this._locate(row, request);
            if (request.is_cancelled())
                return;
            if (row === this._selected)
                this._loadDetails(row);
            if (row.place.nws && !row.point) {
                const {latitude, longitude} = row.place;
                const point = await this._json(`https://api.weather.gov/points/${latitude},${longitude}`, request);
                row.point = point.properties;
                if (row === this._selected)
                    this._loadDetails(row);
            }
            if (row.point && !row.stations) {
                const stations = await this._nwsJson(row.point.observationStations, request);
                row.stations = stations.features.slice(0, 3).map(s => s.properties.stationIdentifier);
            }
            for (const id of row.stations || []) {
                if (request.is_cancelled())
                    return;
                try {
                    const result = await this._json(`https://api.weather.gov/stations/${id}/observations/latest`, request);
                    const data = result.properties;
                    if (!Number.isFinite(data.temperature?.value) ||
                        !(Date.parse(data.timestamp) >= Date.now() - 3 * 3600000))
                        continue;
                    reading ??= data;
                    if (description(data)) {
                        reading = data;
                        break;
                    }
                } catch {
                    // Try the next station.
                }
            }
        } catch {
            // Retry discovery on the next refresh.
        }
        if (request.is_cancelled())
            return;
        if (!reading && row.place) {
            row.stations = null;
            row.pointFailed = !row.point;
            if (row === this._selected && !row.point)
                this._loadDetails(row);
            reading = (await this._meteo(row))?.data;
            if (request.is_cancelled())
                return;
        }
        row.data = reading;
        const humidity = reading?.relativeHumidity?.value;
        if (Number.isFinite(humidity) && humidity >= 0 && humidity <= 100)
            row.humidity.text = row.lastHumidity = Math.round(humidity) + '%';
        else
            row.humidity.text = row.lastHumidity ? '~' + row.lastHumidity : '—';
        if (!reading)
            row.temp.text = row.wind.text = row.observed.text = '—';
        if (!row.place)
            this._unavailable(row);
        else if (!description(reading))
            this._loadDetails(row, true);
        this._render(row);
    }

    /**
     * Marks forecasts and alerts unavailable when a location cannot be resolved.
     * @param {object} row The affected location row.
     */
    _unavailable(row) {
        row.hourly = row.daily = false;
        row.alerts = false;
        if (row === this._selected) {
            this._showForecast();
            this._showAlerts();
        }
    }

    /**
     * Formats current conditions in the selected units and refreshes the selected location’s
     * graphic.
     * @param {object} row Observation data and the labels to update.
     */
    _render(row) {
        const data = row.data;
        const forecast = row.hourly?.[0]?.shortForecast?.trim();
        row.conditions.text = description(data) || (forecast ? 'Forecast: ' + forecast : 'Unavailable');
        if (!data) {
            row.button.accessible_name = [row.location.text, row.conditions.text].join(', ');
            if (row === this._selected)
                this._showGraphic();
            return;
        }
        const metric = this._settings.get_uint('units') === 1;
        const c = data.temperature.value;
        row.temp.text = metric ? `${Math.round(c)}°C` : `${Math.round(c * 1.8 + 32)}°F`;
        if (row === this._selected)
            this._showGraphic();
        const speed = data.windSpeed?.value;
        const degrees = data.windDirection?.value;
        const direction = compass(degrees);
        row.wind.text = Number.isFinite(speed)
            ? (direction ? direction + ' ' : '') + (metric ? `${Math.round(speed)} km/h` : `${Math.round(speed / 1.609344)} mph`) : '—';
        row.button.accessible_name = [row.location.text, row.temp.text, row.conditions.text,
            row.humidity.text, row.wind.text].join(', ');
        row.observed.text = GLib.DateTime.new_from_unix_local(Date.parse(data.timestamp) / 1000).format('%H:%M');
    }
}
