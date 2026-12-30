import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class WeatherPreferences extends ExtensionPreferences {
    /**
     * Builds the tracker’s preferences and binds its controls to GSettings.
     * @param {Adw.PreferencesWindow} window The preferences window supplied by GNOME.
     */
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'Locations',
            description: 'Enter up to 12 locations separated by commas, e.g. 60601, Paris:FR, Tokyo:JP. Press Enter to apply. Open-Meteo receives ZIP codes and city searches. Coordinates go to NWS for US locations and to Open-Meteo for international or fallback weather.',
        });
        window.add(page);
        page.add(group);
        const zips = new Adw.EntryRow({
            title: 'US ZIP codes or City:Country code',
            text: settings.get_string('zip-codes'),
            show_apply_button: true,
        });
        zips.connect('apply', () => settings.set_string('zip-codes', zips.text));
        group.add(zips);

        const units = new Adw.ComboRow({
            title: 'Units',
            model: Gtk.StringList.new(['Fahrenheit (°F, mph)', 'Celsius (°C, km/h)']),
        });
        settings.bind('units', units, 'selected', Gio.SettingsBindFlags.DEFAULT);
        group.add(units);

        const minutes = Adw.SpinRow.new_with_range(1, 60, 1);
        minutes.title = 'Refresh interval (minutes)';
        settings.bind('minutes', minutes, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(minutes);

        const panel = new Adw.SwitchRow({title: 'Show in top panel'});
        settings.bind('panel', panel, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(panel);
        const position = new Adw.ComboRow({
            title: 'Panel position',
            model: Gtk.StringList.new(['Left', 'Center', 'Right']),
        });
        settings.bind('panel-position', position, 'selected', Gio.SettingsBindFlags.NO_SENSITIVITY);
        settings.bind('panel', position, 'sensitive', Gio.SettingsBindFlags.GET);
        group.add(position);

        const transparency = Adw.SpinRow.new_with_range(0, 100, 5);
        transparency.title = 'Background transparency (%)';
        transparency.subtitle = '0% is fully opaque. 100% is fully transparent.';
        settings.bind('transparency', transparency, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(transparency);
    }
}
