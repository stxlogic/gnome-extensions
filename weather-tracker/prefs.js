import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class WeatherPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'Locations',
            description: 'Enter up to 12 comma-separated five-digit ZIP codes. Press Enter to apply. ZIP codes go to Zippopotam.us and coordinates to the National Weather Service.',
        });
        window.add(page);
        page.add(group);
        const zips = new Adw.EntryRow({
            title: 'US ZIP codes',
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

        const transparency = Adw.SpinRow.new_with_range(0, 100, 5);
        transparency.title = 'Background transparency (%)';
        transparency.subtitle = '0% is solid black. 100% is fully transparent.';
        settings.bind('transparency', transparency, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(transparency);
    }
}
