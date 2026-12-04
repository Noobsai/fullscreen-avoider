import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences, gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import MonitorsConfig from './monitors-config.js';

export default class FullscreenAvoiderPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const monitorsConfig = new MonitorsConfig();

        window.connect('close-request', () => {
            monitorsConfig.destroy();
        });

        const page = Adw.PreferencesPage.new();

        const generalGroup = Adw.PreferencesGroup.new();
        generalGroup.set_title(_('Settings'));
        generalGroup.add(buildSwitcher(settings, 'move-hot-corners', _('Move Hot Corners:')));
        generalGroup.add(buildSwitcher(settings, 'move-notifications', _('Move Notifications:')));

        page.add(generalGroup);
        page.add(buildMonitorPriorityGroup(settings, monitorsConfig));

        window.add(page);
    }
}

function buildSwitcher(settings, key, labeltext) {
    const adwrow = new Adw.ActionRow({
        title: labeltext,
    });
    const switcher = new Gtk.Switch({
        active: settings.get_boolean(key),
        valign: Gtk.Align.CENTER,
    });

    settings.bind(key, switcher, 'active', Gio.SettingsBindFlags.DEFAULT);

    adwrow.add_suffix(switcher);
    adwrow.activatable_widget = switcher;

    return adwrow;
}

function buildMonitorPriorityGroup(settings, monitorsConfig) {
    const group = new Adw.PreferencesGroup({
        title: _('Monitor Priority'),
        description: _('The panel will move to the first available monitor from top to bottom'),
    });

    let rows = [];

    const rebuildList = () => {
        // Clear old rows
        rows.forEach(row => group.remove(row));
        rows = [];

        const connected = monitorsConfig.monitors;
        // Array of IDs in priority order, e.g. ['DP-1', 'HDMI-1']
        let savedOrder = settings.get_strv('monitor-priority');

        // If the setting is still empty (first run), populate it with all connected monitors
        if (savedOrder.length === 0 && connected.length > 0) {
            savedOrder = connected.map(m => m.connector);
            settings.set_strv('monitor-priority', savedOrder);
        }

        // Count how many currently connected monitors are enabled
        const enabledCount = savedOrder.filter(id => connected.some(m => m.connector === id)).length;

        // Sort connected monitors: those in savedOrder first, followed by the rest
        const sortedMonitors = [...connected].sort((a, b) => {
            const idxA = savedOrder.indexOf(a.connector);
            const idxB = savedOrder.indexOf(b.connector);
            if (idxA === -1 && idxB === -1) return 0;
            if (idxA === -1) return 1;
            if (idxB === -1) return -1;
            return idxA - idxB;
        });

        sortedMonitors.forEach((monitor, index) => {
            const isEnabled = savedOrder.includes(monitor.connector);
            const canDisable = !isEnabled || enabledCount > 1;

            const row = new Adw.ActionRow({
                title: monitor.displayName,
                subtitle: monitor.isPrimary
                    ? `${monitor.connector} • ${_('Primary')}`
                    : monitor.connector,
            });

            // Move UP button
            const upBtn = new Gtk.Button({
                icon_name: 'go-up-symbolic',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
                sensitive: isEnabled && index > 0,
            });

            // Move DOWN button
            const downBtn = new Gtk.Button({
                icon_name: 'go-down-symbolic',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
                sensitive: isEnabled && index < enabledCount - 1,
            });

            // Monitor enable/disable switch
            const toggle = new Gtk.Switch({
                active: isEnabled,
                valign: Gtk.Align.CENTER,
                sensitive: canDisable,
                tooltip_text: canDisable ? '' : _('At least one monitor must remain enabled'),
            });

            // Reordering logic
            const move = (delta) => {
                const current = settings.get_strv('monitor-priority');
                const pos = current.indexOf(monitor.connector);
                if (pos === -1) return;

                const newPos = pos + delta;
                if (newPos < 0 || newPos >= current.length) return;

                [current[pos], current[newPos]] = [current[newPos], current[pos]];
                settings.set_strv('monitor-priority', current);
                rebuildList();
            };

            upBtn.connect('clicked', () => move(-1));
            downBtn.connect('clicked', () => move(1));

            toggle.connect('notify::active', () => {
                let current = settings.get_strv('monitor-priority');
                if (toggle.active) {
                    if (!current.includes(monitor.connector))
                        current.push(monitor.connector);
                } else {
                    current = current.filter(id => id !== monitor.connector);
                }
                settings.set_strv('monitor-priority', current);
                rebuildList();
            });

            row.add_suffix(upBtn);
            row.add_suffix(downBtn);
            row.add_suffix(toggle);

            group.add(row);
            rows.push(row);
        });
    };

    const signalId = monitorsConfig.connect('updated', rebuildList);
    group.connect('destroy', () => monitorsConfig.disconnect(signalId));

    rebuildList();

    return group;
}
