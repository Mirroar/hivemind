import type ProcessInterface from '../process/process-interface';
import type {Container} from '../utils/container';

/**
 * Creates a creep role or spawn role. The kernel does not know what roles are;
 * whichever plugin provides the `creepRoleRegistry` / `spawnRoleRegistry`
 * services decides which type of object it accepts.
 */
export type RoleFactory = () => unknown;

/**
 * Receives the roles contributed by plugins.
 */
export interface RoleRegistry {
	register: (name: string, role: unknown) => void;
}

declare global {
	interface DependencyInjectionContainer {
		creepRoleRegistry: RoleRegistry;
		spawnRoleRegistry: RoleRegistry;
	}
}

/**
 * Named steps of a game tick, run in this order by the tick loop.
 *
 * - start: housekeeping before anything else (memory cleanup).
 * - init: basic per-tick setup of game data.
 * - beforeCreeps / afterCreeps: extension points around creep logic.
 * - rooms, strategy, empire: room, shard-level and empire-level logic.
 * - visuals: visualizations and other always-run bookkeeping.
 * - end: final debug output, after everything else ran.
 */
export type Phase = 'start' | 'init' | 'beforeCreeps' | 'creeps' | 'afterCreeps' | 'rooms' | 'strategy' | 'empire' | 'visuals' | 'end';

/**
 * Hooks are either run in a phase, or at special points in the lifecycle:
 * - onGlobalReset: after settings, services and roles were installed.
 * - onMemoryReparse: when Memory had to be force-parsed instead of reusing
 *   the object from the previous tick.
 */
export type HookName = Phase | 'onGlobalReset' | 'onMemoryReparse';

export interface ProcessSpec {
	/** Id used in process memory and for overriding processes of other plugins. */
	id: string;
	process: new (parameters: ProcessParameters) => ProcessInterface;
	phase: Phase;
	/** One of the PROCESS_PRIORITY_* constants from `hivemind`. */
	priority?: number;
	interval?: number | (() => number);
	/** If set and returning false, the process is not run (or even set up). */
	when?: () => boolean;
	requireSegments?: boolean;
}

export interface Plugin {
	name: string;
	/** Names of plugins that must be installed earlier in the list. */
	dependsOn?: string[];
	/** Setting defaults, applied between `settings.default` and `settings.local`. */
	settings?: Partial<SettingsObject>;
	/**
	 * Registers container services. Later plugins override earlier ones.
	 *
	 * Replace services here, not from a hook: creep roles and spawn roles are
	 * constructed (and may capture services from the container) before any
	 * `onGlobalReset` hook runs, so a service replaced in a hook would not be
	 * seen by roles that were already built.
	 */
	services?: (container: Container) => void;
	creepRoles?: Record<string, RoleFactory>;
	spawnRoles?: Record<string, RoleFactory>;
	processes?: ProcessSpec[];
	/** Hooks run in their phase before that phase's processes, or at lifecycle points. */
	hooks?: Partial<Record<HookName, () => void>>;
}

/**
 * Identity function that helps with type inference when declaring plugins.
 */
export function definePlugin(plugin: Plugin): Plugin {
	return plugin;
}
