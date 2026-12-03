import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { State, Urgency } from 'resource:///org/gnome/shell/ui/messageTray.js';
import Meta from 'gi://Meta';

const LM = Main.layoutManager;
const MT = Main.messageTray;
const Display = global.display;

export default class FullscreenAvoider extends Extension {
    get_target_monitor() {
        const priorityList = this._settings.get_strv('monitor-priority');

        // If the priority list is not configured yet (empty), fall back to default behavior
        if (!priorityList) {
            if (!LM.primaryMonitor.inFullscreen) {
                return LM.primaryMonitor;
			}

            return LM.monitors.find(m => !m.inFullscreen) ?? null;
        }

        const monitorManager = global.backend.get_monitor_manager();

        // Find the first connected and non-fullscreen monitor strictly following the priority list from top to bottom
        for (const connector of priorityList) {
            const index = monitorManager.get_monitor_for_connector(connector);
            const monitor = index >= 0 ? LM.monitors[index] : null;

            if (monitor && !monitor.inFullscreen) {
                return monitor;
			}
        }

        return null;
    }

    fullscreen_changed() {
        if (LM.monitors.length < 2){
            return;
		}

        const targetMonitor = this.get_target_monitor();
        if (targetMonitor) {
            this.move_all(targetMonitor);
		}
    }

    move_all(monitor) {
        if (!monitor || this._panel_monitor_index === monitor.index) {
            return;
		}

        this._panel_monitor_index = monitor.index;
        this.move_panel(monitor);
        this.move_hotcorners(monitor);
        this.move_notifications(monitor);
    }

    move_panel(monitor) {
        LM.panelBox.set_position(monitor.x, monitor.y);
        LM.panelBox.set_size(monitor.width, -1);
        LM.panelBox.visible = true;
    }

    move_hotcorners(monitor) {
        if (!this._settings.get_boolean('move-hot-corners')) {
            return;
		}

        const old_index = LM.primaryIndex;
        LM.primaryIndex = monitor.index;
        LM._updateHotCorners();
        LM.primaryIndex = old_index;
    }

    move_notifications(monitor) {
        if (!this._settings.get_boolean('move-notifications')) {
            return;
		}

        if (MT._constraint) {
            MT._constraint.index = monitor.index;
		}
    }

    create_notifications_constraint(monitor) {
        const constraint = MT.get_constraints()[0];
        if (constraint) {
            constraint.index = monitor.index;
            MT._constraint = constraint;
        }
    }

	// To show notification on the second screen after moving the panel
    patch_updateState() {
        const patches = [
            { from: 'Main.layoutManager.primaryMonitor.', to: 'Main.layoutManager.monitors[this._constraint.index].' },
        ];

        const func = this._original_updateState.toString();
        MT._updateState = this.patch_function(func, patches, 'Main, State, Urgency', [Main, State, Urgency]);
    }

	// To grab a window from the second screen after moving the panel (fixes #5)
    patch_getDraggableWindowForPosition() {
        const patches = [
            { from: 'metaWindow.is_on_primary_monitor()', to: 'true' },
        ];

        const func = this._original_getDraggableWindowForPosition.toString();
        Main.panel._getDraggableWindowForPosition = this.patch_function(func, patches, 'Main, Meta', [Main, Meta]);
    }

    patch_function(func, patches, import_names = '', import_refs = []) {
        const args = func.substring(func.indexOf('(') + 1, func.indexOf(')')).split(', ');
        let body = func.substring(func.indexOf('{') + 1, func.lastIndexOf('}'));
        for (const { from, to } of patches) {
            body = body.replaceAll(from, to);
        }

        return new Function(import_names, `return function(${args}){ ${body} };`)(...import_refs);
    }

    enable() {
        this._original_updateState = MT._updateState;
        this._original_getDraggableWindowForPosition = Main.panel._getDraggableWindowForPosition;
        this._settings = this.getSettings();
        this._panel_monitor_index = LM.primaryIndex;

        this._on_fullscreen = Display.connect('in-fullscreen-changed', this.fullscreen_changed.bind(this));
        this._on_monitors_changed = LM.connect('monitors-changed', this.fullscreen_changed.bind(this));
        this._on_priority_changed = this._settings.connect('changed::monitor-priority', this.fullscreen_changed.bind(this));

        this.create_notifications_constraint(LM.primaryMonitor);
        this.patch_updateState();
        this.patch_getDraggableWindowForPosition();
        this.fullscreen_changed();
    }

    disable() {
        if (LM.primaryMonitor) {
            this.move_all(LM.primaryMonitor);
		}

        Display.disconnect(this._on_fullscreen);
        LM.disconnect(this._on_monitors_changed);
        this._settings.disconnect(this._on_priority_changed);

        MT._updateState = this._original_updateState;
        Main.panel._getDraggableWindowForPosition = this._original_getDraggableWindowForPosition;
        delete MT._constraint;

        delete this._original_updateState;
        delete this._original_getDraggableWindowForPosition;
        delete this._settings;
        delete this._panel_monitor_index;
        delete this._on_fullscreen;
        delete this._on_monitors_changed;
        delete this._on_priority_changed;
    }
}
