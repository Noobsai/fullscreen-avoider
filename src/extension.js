import { Extension, InjectionManager } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Meta from 'gi://Meta';

const LM = Main.layoutManager;
const MT = Main.messageTray;
const Display = global.display;

export default class FullscreenAvoider extends Extension {
    get_target_monitor() {
        const priorityList = this._settings.get_strv('monitor-priority');

        // If the priority list is not configured yet (empty), fall back to default behavior
        if (!priorityList?.length) {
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
        if (LM.monitors.length < 2) {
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
            LM._updateHotCorners();
            return;
        }

        const old_index = LM.primaryIndex;
        LM.primaryIndex = monitor.index;
        LM._updateHotCorners();
        LM.primaryIndex = old_index;
    }

    move_notifications(monitor) {
        if (!MT._constraint) {
            return;
        }

        if (!this._settings.get_boolean('move-notifications')) {
            MT._constraint.index = LM.primaryIndex;
            return;
        }

        MT._constraint.index = monitor.index;
    }

    // Cache the message tray monitor constraint so we can update its target monitor index
    create_notifications_constraint(monitor) {
        const constraint = MT.get_constraints()[0];
        if (constraint) {
            constraint.index = monitor.index;
            MT._constraint = constraint;
        }
    }

    // Show notifications on the active panel monitor
    patch_updateState() {
        this._injectionManager.overrideMethod(Object.getPrototypeOf(MT), '_updateState', original => function (...parameters) {
            const primaryMonitor = LM.primaryMonitor;
            const monitor = LM.monitors[this._constraint?.index] ?? primaryMonitor;
            if (!primaryMonitor || monitor === primaryMonitor) {
                return original.apply(this, parameters);
            }

            const descriptor = Object.getOwnPropertyDescriptor(primaryMonitor, 'inFullscreen');
            Object.defineProperty(primaryMonitor, 'inFullscreen', {
                value: monitor.inFullscreen,
                configurable: true,
            });
            try {
                return original.apply(this, parameters);
            } finally {
                if (descriptor) {
                    Object.defineProperty(primaryMonitor, 'inFullscreen', descriptor);
                } else {
                    delete primaryMonitor.inFullscreen;
                }
            }
        });
    }

    // Allow dragging a maximized window from the target monitor after moving the panel (fixes #5)
    patch_getDraggableWindowForPosition() {
        this._injectionManager.overrideMethod(Object.getPrototypeOf(Main.panel), '_getDraggableWindowForPosition', originalMethod => {
            return function (...args) {
                const panelMonitor = LM.findMonitorForActor(LM.panelBox) ?? LM.primaryMonitor;
                const origIsOnPrimary = Meta.Window.prototype.is_on_primary_monitor;
                Meta.Window.prototype.is_on_primary_monitor = function () {
                    return this.get_monitor() === panelMonitor?.index;
                };

                try {
                    return originalMethod.apply(this, args);
                } finally {
                    Meta.Window.prototype.is_on_primary_monitor = origIsOnPrimary;
                }
            };
        });
    }

    enable() {
        this._injectionManager = new InjectionManager();

        this._settings = this.getSettings();
        this._panel_monitor_index = LM.primaryIndex;

        this._on_fullscreen = Display.connect('in-fullscreen-changed', this.fullscreen_changed.bind(this));
        this._on_monitors_changed = LM.connect('monitors-changed', this.fullscreen_changed.bind(this));
        this._on_priority_changed = this._settings.connect('changed::monitor-priority', this.fullscreen_changed.bind(this));
        this._on_notifications_changed = this._settings.connect('changed::move-notifications', () => {
            const currentMonitor = LM.monitors[this._panel_monitor_index] ?? LM.primaryMonitor;
            this.move_notifications(currentMonitor);
        });
        this._on_hotcorners_changed = this._settings.connect('changed::move-hot-corners', () => {
            const currentMonitor = LM.monitors[this._panel_monitor_index] ?? LM.primaryMonitor;
            this.move_hotcorners(currentMonitor);
        });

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
        this._settings.disconnect(this._on_notifications_changed);
        this._settings.disconnect(this._on_hotcorners_changed);

        this._injectionManager.clear();

        delete MT._constraint;
        this._injectionManager = null;
        this._settings = null;
        this._panel_monitor_index = null;
        this._on_fullscreen = null;
        this._on_monitors_changed = null;
        this._on_priority_changed = null;
        this._on_notifications_changed = null;
        this._on_hotcorners_changed = null;
    }
}
