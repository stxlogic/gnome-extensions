import Gtk from 'gi://Gtk';
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class NewsPreferences extends ExtensionPreferences {
    /**
     * Builds the tracker’s preferences and binds its controls to GSettings.
     * @param {Adw.PreferencesWindow} window The preferences window supplied by GNOME.
     */
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'News sources',
            description: 'Enter up to five RSS or Atom URLs separated by spaces. Press Enter to apply.',
        });
        window.add(page);
        page.add(group);
        const feeds = new Adw.EntryRow({
            title: 'Feed URLs',
            text: settings.get_string('feeds'),
            show_apply_button: true,
        });
        feeds.connect('apply', () => settings.set_string('feeds', feeds.text));
        group.add(feeds);

        const minutes = Adw.SpinRow.new_with_range(1, 60, 1);
        minutes.title = 'Refresh interval (minutes)';
        settings.bind('minutes', minutes, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(minutes);

        const placement = new Adw.PreferencesGroup({title: 'Display'});
        page.add(placement);
        const panel = new Adw.SwitchRow({
            title: 'Show in top panel',
            subtitle: 'Click the news icon for headlines. Turn off to use the desktop widget.',
        });
        settings.bind('panel', panel, 'active', Gio.SettingsBindFlags.DEFAULT);
        placement.add(panel);
        const position = new Adw.ComboRow({
            title: 'Panel position',
            model: Gtk.StringList.new(['Left', 'Center', 'Right']),
        });
        settings.bind('panel-position', position, 'selected', Gio.SettingsBindFlags.NO_SENSITIVITY);
        settings.bind('panel', position, 'sensitive', Gio.SettingsBindFlags.GET);
        placement.add(position);

        const transparency = Adw.SpinRow.new_with_range(0, 100, 5);
        transparency.title = 'Background transparency (%)';
        transparency.subtitle = '0% is fully opaque. 100% is fully transparent.';
        settings.bind('transparency', transparency, 'value', Gio.SettingsBindFlags.DEFAULT);
        placement.add(transparency);

        const display = new Adw.PreferencesGroup({title: 'Articles'});
        page.add(display);
        for (const [key, title, max] of [['maximum', 'Maximum articles', 50], ['visible', 'Visible articles', 10]]) {
            const row = Adw.SpinRow.new_with_range(1, max, 1);
            row.title = title;
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            display.add(row);
        }
        for (const [key, title] of [
            ['thumbnails', 'Show thumbnails'],
            ['ages', 'Show publication age'],
            ['summaries', 'Expand summaries on click'],
            ['tracking', 'Track read articles'],
            ['newest', 'Newest first'],
        ]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            display.add(row);
        }
        const clear = new Adw.ActionRow({title: 'Clear read history', activatable: true});
        clear.connect('activated', () => settings.reset('history'));
        display.add(clear);
    }
}
