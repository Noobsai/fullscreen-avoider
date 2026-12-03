import GObject from 'gi://GObject';
import Gio from 'gi://Gio';

const XML_INTERFACE = `
<node>
    <interface name="org.gnome.Mutter.DisplayConfig">
        <method name="GetCurrentState">
            <arg name="serial" direction="out" type="u" />
            <arg name="monitors" direction="out" type="a((ssss)a(siiddada{sv})a{sv})" />
            <arg name="logical_monitors" direction="out" type="a(iiduba(ssss)a{sv})" />
            <arg name="properties" direction="out" type="a{sv}" />
        </method>
        <signal name="MonitorsChanged" />
    </interface>
</node>`;

const DisplayConfigProxy = Gio.DBusProxy.makeProxyWrapper(XML_INTERFACE);

export default GObject.registerClass({
    Signals: {
        'updated': {},
    },
}, class MonitorsConfig extends GObject.Object {
    constructor() {
        super();

        this._monitors = [];
        this._proxy = new DisplayConfigProxy(
            Gio.DBus.session,
            'org.gnome.Mutter.DisplayConfig',
            '/org/gnome/Mutter/DisplayConfig'
        );

        this._signalId = this._proxy.connectSignal(
            'MonitorsChanged',
            () => this._updateMonitors()
        );

        this._updateMonitors();
    }

    async _updateMonitors() {
        try {
            const [, monitors, logicalMonitors] = await this._proxy.GetCurrentStateAsync();

            // Collect a set of active connectors from logical_monitors
            const activeConnectors = new Set();
            let primaryConnector = null;

            for (const logical of logicalMonitors) {
                const [, , , , isPrimary, specsList] = logical;
                for (const [connector] of specsList) {
                    activeConnectors.add(connector);
                    if (isPrimary)
                        primaryConnector = connector;
                }
            }

            // Build a clean list for the preferences UI
            this._monitors = monitors.map(([specs, , props], index) => {
                const [connector, vendor, product, serial] = specs;
                const displayName = props['display-name']?.unpack() || product || connector;

                return {
                    index,
                    connector,
                    displayName,
                    label: `${displayName} (${connector})`, // Ready-to-use label for ComboRow
                    id: `${connector}|${vendor}|${product}|${serial}`, // • Unique ID for GSettings
                    active: activeConnectors.has(connector),
                    isPrimary: connector === primaryConnector,
                };
            });

            this.emit('updated');
        } catch (err) {
            console.error('Failed to fetch monitors via D-Bus:', err);
        }
    }

    get monitors() {
        return this._monitors;
    }

    destroy() {
        if (this._signalId && this._proxy) {
            this._proxy.disconnectSignal(this._signalId);
            this._signalId = null;
        }
        this._proxy = null;
    }
});
