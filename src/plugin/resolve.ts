/**
 * Pure logic for combining plugins. This file must not have any runtime
 * imports, so it can be checked outside of the game (scripts/check-plugins.cjs).
 */

import type {HookName, Phase, Plugin, ProcessSpec} from './types';
import type Role from 'role/role';
import type SpawnRole from 'spawn-role/spawn-role';

export const PHASES: readonly Phase[] = [
	'start',
	'init',
	'beforeCreeps',
	'creeps',
	'afterCreeps',
	'rooms',
	'strategy',
	'empire',
	'visuals',
	'end',
];

const HOOK_NAMES: readonly HookName[] = [...PHASES, 'onGlobalReset', 'onMemoryReparse'];

export interface ResolvedProcess extends ProcessSpec {
	plugin: string;
}

export interface ResolvedRole<T> {
	name: string;
	plugin: string;
	create: () => T;
}

export interface ResolvedPlugins {
	plugins: Plugin[];
	processes: Record<Phase, ResolvedProcess[]>;
	hooks: Record<HookName, Array<{plugin: string; run: () => void}>>;
	creepRoles: Array<ResolvedRole<Role>>;
	spawnRoles: Array<ResolvedRole<SpawnRole>>;
	/** Human readable list of things a later plugin replaced. */
	overrides: string[];
}

function addRole<T>(
	list: Array<ResolvedRole<T>>,
	kind: string,
	role: ResolvedRole<T>,
	overrides: string[],
) {
	const index = list.findIndex(existing => existing.name === role.name);
	if (index >= 0) {
		overrides.push(kind + ':' + role.name + ' ' + role.plugin + ' (was ' + list[index].plugin + ')');
		list[index] = role;
		return;
	}

	list.push(role);
}

/**
 * Validates a list of plugins and merges their contributions.
 *
 * Later plugins override earlier ones for processes (by id), creep roles and
 * spawn roles (by name). Overridden entries keep the position of the entry
 * they replace.
 */
export function resolvePlugins(plugins: Plugin[]): ResolvedPlugins {
	const processes: Partial<Record<Phase, ResolvedProcess[]>> = {};
	for (const phase of PHASES) processes[phase] = [];

	const hooks: Partial<Record<HookName, Array<{plugin: string; run: () => void}>>> = {};
	for (const hook of HOOK_NAMES) hooks[hook] = [];

	const result: ResolvedPlugins = {
		plugins,
		processes: processes as ResolvedPlugins['processes'],
		hooks: hooks as ResolvedPlugins['hooks'],
		creepRoles: [],
		spawnRoles: [],
		overrides: [],
	};

	const installed = new Set<string>();
	const processPhases = new Map<string, Phase>();

	for (const plugin of plugins) {
		if (installed.has(plugin.name)) throw new Error('duplicate plugin name: ' + plugin.name);

		for (const dependency of plugin.dependsOn || []) {
			if (!installed.has(dependency)) {
				throw new Error('missing dependency: plugin "' + plugin.name + '" needs "' + dependency + '" to be installed before it');
			}
		}

		installed.add(plugin.name);

		for (const hook of Object.keys(plugin.hooks || {})) {
			if (!HOOK_NAMES.includes(hook as HookName)) {
				throw new Error('unknown hook "' + hook + '" in plugin "' + plugin.name + '"');
			}
		}

		const ownProcessIds = new Set<string>();

		for (const hook of HOOK_NAMES) {
			const run = plugin.hooks?.[hook];
			if (run) result.hooks[hook].push({plugin: plugin.name, run});
		}

		for (const spec of plugin.processes || []) {
			if (!PHASES.includes(spec.phase)) {
				throw new Error('unknown phase "' + String(spec.phase) + '" for process "' + spec.id + '"');
			}

			if (ownProcessIds.has(spec.id)) {
				throw new Error('duplicate process id "' + spec.id + '" in plugin "' + plugin.name + '"');
			}

			ownProcessIds.add(spec.id);

			const resolved: ResolvedProcess = {...spec, plugin: plugin.name};
			const existingPhase = processPhases.get(spec.id);
			if (existingPhase) {
				if (existingPhase !== spec.phase) {
					throw new Error('phase mismatch: process "' + spec.id + '" of plugin "' + plugin.name + '" is in phase "' + spec.phase + '", but the process it overrides is in "' + existingPhase + '"');
				}

				const list = result.processes[existingPhase];
				const index = list.findIndex(process => process.id === spec.id);
				result.overrides.push('process:' + spec.id + ' ' + plugin.name + ' (was ' + list[index].plugin + ')');
				list[index] = resolved;
				continue;
			}

			processPhases.set(spec.id, spec.phase);
			result.processes[spec.phase].push(resolved);
		}

		for (const name of Object.keys(plugin.creepRoles || {})) {
			addRole(result.creepRoles, 'creepRole', {name, plugin: plugin.name, create: plugin.creepRoles[name]}, result.overrides);
		}

		for (const name of Object.keys(plugin.spawnRoles || {})) {
			addRole(result.spawnRoles, 'spawnRole', {name, plugin: plugin.name, create: plugin.spawnRoles[name]}, result.overrides);
		}
	}

	return result;
}

/**
 * Merges settings layers; later layers win. Every key is assigned, including
 * null values, which are used to disable default filters.
 */
export function mergeSettings(layers: Array<Partial<SettingsObject> | undefined>): Partial<SettingsObject> {
	const result: Partial<SettingsObject> = {};
	for (const layer of layers) {
		if (!layer) continue;

		for (const key of Object.keys(layer)) {
			result[key] = layer[key] as unknown;
		}
	}

	return result;
}
