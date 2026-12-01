import {mergeSettings} from './plugin/resolve';

declare global {
	interface SettingsObject {
		treatNonAlliesAsEnemies: boolean;
	}

	interface KernelMemory {
		settings?: Partial<SettingsObject>;
	}
}

class SettingsManager {
	values: SettingsObject;
	private readonly pluginLayers: Array<Partial<SettingsObject>> = [];
	private localLayer: Partial<SettingsObject>;

	/**
	 * Creates a new SettingsManager instance.
	 *
	 * Settings values will be loaded from plugins and memory as they become
	 * available. Until the first plugin adds its defaults, no setting is set.
	 */
	constructor() {
		this.rebuild();
	}

	/**
	 * Adds default values provided by a plugin.
	 *
	 * Plugin values override those of plugins added earlier, but are overridden
	 * by local settings and by values stored in memory.
	 *
	 * @param {object} layer
	 *   Settings provided by a plugin.
	 */
	addPluginSettings(layer: Partial<SettingsObject>) {
		this.pluginLayers.push(layer);
		this.rebuild();
	}

	/**
	 * Sets the local settings, which override all plugin defaults.
	 *
	 * @param {object} layer
	 *   Settings provided by the bot's entry point (`settings.local`).
	 */
	setLocalSettings(layer: Partial<SettingsObject>) {
		this.localLayer = layer;
		this.rebuild();
	}

	/**
	 * Gets the value for a setting.
	 *
	 * @param {string} key
	 *   The key for the setting to get.
	 *
	 * @return {mixed}
	 *   The value for this setting.
	 */
	get<T extends keyof SettingsObject>(key: T) {
		// @todo Periodically check if a setting was changed in memory.
		return this.values[key];
	}

	/**
	 * Overrides the value for a setting in persistent memory.
	 *
	 * @param {string} key
	 *   The key for the setting to set.
	 * @param {string} value
	 *   The value for the setting to set.
	 */
	set<T extends keyof SettingsObject>(key: T, value: SettingsObject[T]) {
		if (typeof this.values[key] === 'undefined') return;
		if (typeof value === 'undefined') return;
		if (!Memory.hivemind.settings) Memory.hivemind.settings = {};

		this.values[key] = value;
		Memory.hivemind.settings[key] = value;
	}

	/**
	 * Removes memory override for a setting.
	 *
	 * @param {string} key
	 *   The key for the setting to reset.
	 */
	reset<T extends keyof SettingsObject>(key: T) {
		// @todo Reload values from local or base settings.
		if (typeof this.values[key] === 'undefined') return;
		if (!Memory.hivemind.settings) return;

		delete Memory.hivemind.settings[key];
	}

	/**
	 * Calculates current values from all sources.
	 *
	 * Order of precedence (later wins): plugin settings in plugin order,
	 * local settings, memory overrides.
	 */
	private rebuild() {
		this.values = mergeSettings([...this.pluginLayers, this.localLayer]) as SettingsObject;

		// Add user settings from memory.
		if (Memory.hivemind?.settings) {
			_.each(Memory.hivemind.settings, (value: unknown, key) => {
				if (typeof this.values[key] === 'undefined') return;

				this.values[key] = value;
			});
		}
	}
}

const settings = new SettingsManager();

export default settings;
export {
	SettingsManager,
};
