import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class StockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'Watchlist',
            description: 'Enter up to 12 comma-separated symbols. Press Enter to apply. Symbols are sent to Yahoo Finance. Quotes may be delayed.',
        });
        window.add(page);
        page.add(group);
        const symbols = new Adw.EntryRow({
            title: 'Ticker symbols',
            text: settings.get_string('symbols'),
            show_apply_button: true,
        });
        symbols.connect('apply', () => settings.set_string('symbols', symbols.text));
        group.add(symbols);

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
