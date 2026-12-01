// The references make consumers of the compiled package see the ambient declarations.
/* eslint-disable @typescript-eslint/triple-slash-reference */
/// <reference path="../settings.d.ts" />

import {standardBase} from './base';
import {standardEmpire} from './empire';
import {standardStrategy} from './strategy';
import type {Plugin} from '@hivemind-bot/core/plugin/types';

/**
 * The plugins that make up the standard bot, in installation order.
 */
export const standardPlugins: Plugin[] = [
	standardBase,
	standardStrategy,
	standardEmpire,
];

/**
 * Removes plugins by name, e.g. to replace them with custom ones.
 *
 * @param {Plugin[]} plugins
 *   List of plugins to filter.
 * @param {string[]} names
 *   Names of the plugins to remove.
 *
 * @return {Plugin[]}
 *   A new list without the named plugins.
 */
export function without(plugins: Plugin[], ...names: string[]): Plugin[] {
	return plugins.filter(plugin => !names.includes(plugin.name));
}
