/* global RawMemory */

import {PHASES, resolvePlugins} from './resolve';
import type {ResolvedProcess} from './resolve';
import type {HookName, Phase, Plugin} from './types';
import hivemind, {
	PROCESS_PRIORITY_ALWAYS,
	PROCESS_PRIORITY_DEFAULT,
	PROCESS_PRIORITY_HIGH,
	PROCESS_PRIORITY_LOW,
} from '../hivemind';
import container, {Container} from '../utils/container';
import type {RelationsConfig} from '../relations';
import settings from '../settings-manager';
import SegmentedMemory from '../utils/segmented-memory';
import stats from '../utils/stats';
import {ErrorMapper} from '../utils/ErrorMapper';
import * as Profiler from '../utils/Profiler';

export interface BotOptions {
	/** Log which plugin overrides contributions of earlier plugins. Default: true */
	logOverrides?: boolean;
	/** Local settings overrides, applied after all plugin settings. */
	settings?: Partial<SettingsObject>;
	/** Usernames of allies and enemies (`relations.local`). */
	relations?: RelationsConfig;
}

export interface Bot {
	/** Main loop to export from the entry point. */
	loop: () => void;
	/** Lists everything that is installed and the order in which things run. */
	describe: () => string;
}

declare global {
	interface RawMemory {
		_parsed: Memory;
	}

	namespace NodeJS {
		interface Global {
			Memory: Memory;
			Profiler: Profiler;
			hivemindBot: Bot;
		}
	}

	const _: typeof _;
}

const priorityNames = {
	[PROCESS_PRIORITY_LOW]: 'LOW',
	[PROCESS_PRIORITY_DEFAULT]: 'DEFAULT',
	[PROCESS_PRIORITY_HIGH]: 'HIGH',
	[PROCESS_PRIORITY_ALWAYS]: 'ALWAYS',
};

/**
 * Creates a bot from a list of plugins.
 *
 * This installs all plugin contributions into the kernel right away (as
 * the entry point of a bot is evaluated on global reset) and returns the
 * main loop, which runs all plugin hooks and processes phase by phase.
 *
 * @param {Plugin[]} plugins
 *   Plugins to install. Later plugins override earlier ones.
 * @param {BotOptions} options
 *   Options for the bot.
 *
 * @return {Bot}
 *   The bot's main loop and helpers.
 */
export function createBot(plugins: Plugin[], options: BotOptions = {}): Bot {
	console.log('new global reset');

	global.Profiler = Profiler.init();
	global.hivemind = hivemind;

	hivemind.relations.configure(options.relations);
	hivemind.setSegmentedMemory(new SegmentedMemory());
	hivemind.logGlobalReset();

	const resolved = resolvePlugins(plugins);
	const overrides = [...resolved.overrides];

	for (const plugin of plugins) {
		if (plugin.settings) settings.addPluginSettings(plugin.settings);
	}

	if (options.settings) settings.setLocalSettings(options.settings);

	installServices(plugins, overrides);

	for (const role of resolved.creepRoles) {
		container.get('creepRoleRegistry').register(role.name, role.create());
	}

	for (const role of resolved.spawnRoles) {
		container.get('spawnRoleRegistry').register(role.name, role.create());
	}

	if (options.logOverrides !== false) {
		for (const override of overrides) hivemind.log('plugin').debug('Override', override);
	}

	runHooks('onGlobalReset');

	function runHooks(hook: HookName) {
		for (const entry of resolved.hooks[hook]) entry.run();
	}

	function runProcess(spec: ResolvedProcess) {
		if (spec.when && !spec.when()) return;

		const processOptions: ProcessParameters = {};
		if (spec.interval !== undefined) processOptions.interval = typeof spec.interval === 'function' ? spec.interval() : spec.interval;
		if (spec.priority !== undefined) processOptions.priority = spec.priority;
		if (spec.requireSegments !== undefined) processOptions.requireSegments = spec.requireSegments;

		hivemind.runProcess(spec.id, spec.process, processOptions);
	}

	function runPhase(phase: Phase) {
		runHooks(phase);
		for (const spec of resolved.processes[phase]) runProcess(spec);
	}

	let lastTime = 0;
	let lastMemory: Memory = null;

	function useMemoryFromHeap() {
		if (lastTime && lastMemory && Game.time === lastTime + 1) {
			delete global.Memory;
			global.Memory = lastMemory;
			RawMemory._parsed = lastMemory;
		}
		else {
			// Force parsing of Memory.
			// eslint-disable-next-line no-unused-expressions
			Memory.rooms;
			lastMemory = RawMemory._parsed;
			runHooks('onMemoryReparse');
			hivemind.log('memory').debug('Force-parsed memory.');
		}

		lastTime = Game.time;
	}

	/**
	 * Saves CPU stats for the current tick to memory.
	 */
	function recordStats() {
		if (Game.time % 10 === 0 && Game.cpu.bucket < 9800) {
			hivemind.log('main').info('Bucket:', Game.cpu.bucket);
		}

		const time = Game.cpu.getUsed();

		if (time > Game.cpu.limit * 1.2) {
			hivemind.log('cpu').info('High CPU:', time + '/' + Game.cpu.limit);
		}

		stats.recordStat('cpu_total', time);
		stats.recordStat('bucket', Game.cpu.bucket);
		stats.recordStat('creeps', _.size(Game.creeps));
	}

	function runTick() {
		useMemoryFromHeap();

		hivemind.segmentMemory.manage();

		if (hivemind.migrateData()) return;

		hivemind.onTickStart();

		for (const phase of PHASES) runPhase(phase);

		recordStats();
	}

	function describe(): string {
		const lines: string[] = [];
		lines.push('Plugins: ' + plugins.map(plugin => plugin.name).join(', '));

		for (const phase of PHASES) {
			lines.push('', 'Phase ' + phase + ':');
			for (const entry of resolved.hooks[phase]) lines.push('  hook     ' + entry.plugin);
			for (const spec of resolved.processes[phase]) {
				const details = [
					spec.plugin,
					spec.id,
					spec.priority === undefined ? '' : priorityNames[spec.priority] || String(spec.priority),
					spec.interval === undefined ? '' : 'interval=' + (typeof spec.interval === 'function' ? 'dynamic' : spec.interval),
					spec.when ? 'conditional' : '',
					spec.requireSegments ? 'requireSegments' : '',
				];
				lines.push('  process  ' + details.filter(Boolean).join('  '));
			}
		}

		lines.push(
			'',
			'Global reset hooks: ' + resolved.hooks.onGlobalReset.map(entry => entry.plugin).join(', '),
			'Memory reparse hooks: ' + resolved.hooks.onMemoryReparse.map(entry => entry.plugin).join(', '),
			'Creep roles: ' + resolved.creepRoles.map(role => role.name + ' (' + role.plugin + ')').join(', '),
			'Spawn roles: ' + resolved.spawnRoles.map(role => role.name + ' (' + role.plugin + ')').join(', '),
			'Services: ' + Object.keys(container.constructors).join(', '),
			'Overrides: ' + (overrides.length > 0 ? overrides.join('; ') : 'none'),
		);

		return lines.join('\n');
	}

	const bot: Bot = {
		loop: ErrorMapper.wrapLoop(runTick),
		describe,
	};

	global.hivemindBot = bot;

	return bot;
}

/**
 * Lets all plugins register container services, noting which ones replace
 * services registered by earlier plugins.
 *
 * @param {Plugin[]} plugins
 *   Plugins to install, in order.
 * @param {string[]} overrides
 *   List of overrides to add to.
 */
function installServices(plugins: Plugin[], overrides: string[]) {
	const owners = new Map<string, string>();

	for (const plugin of plugins) {
		if (!plugin.services) continue;

		const recorder: Container = Object.create(container) as Container;
		recorder.set = (key, generator) => {
			if (owners.has(key)) overrides.push('service:' + key + ' ' + plugin.name + ' (was ' + owners.get(key) + ')');
			owners.set(key, plugin.name);
			container.set(key, generator);
		};

		plugin.services(recorder);
	}
}
