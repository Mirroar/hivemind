import settings from './settings-manager';
import {getUsername} from './utils/account';

export interface RelationsConfig {
	allies?: string[];
	enemies?: string[];
}

export default class Relations {
	readonly allies: string[];
	readonly enemies: string[];

	/**
	 * Relations determine how we act towards other users.
	 * @constructor
	 *
	 * @param {RelationsConfig} config
	 *   Lists of allied and enemy usernames.
	 */
	constructor(config?: RelationsConfig) {
		this.allies = [];
		this.enemies = [];

		this.configure(config);
	}

	/**
	 * Adds allies and enemies from a configuration.
	 *
	 * Keeps the same instance, so references to it stay valid.
	 *
	 * @param {RelationsConfig} config
	 *   Lists of allied and enemy usernames.
	 */
	configure(config?: RelationsConfig) {
		if (config?.allies) {
			for (const ally of config.allies) {
				this.allies.push(ally);
			}
		}

		if (config?.enemies) {
			for (const enemy of config.enemies) {
				this.enemies.push(enemy);
			}
		}
	}

	/**
	 * Checks if a user is considered our ally.
	 *
	 * @param {string} username
	 *   The name of the user to check.
	 *
	 * @return {boolean} true if the user is our ally.
	 */
	isAlly(username: string): boolean {
		if (username === getUsername()) return true;

		return username && this.allies.includes(username);
	}

	/**
	 * Checks if a user is considered our enemy.
	 *
	 * @param {string} username
	 *   The name of the user to check.
	 *
	 * @return {boolean} true if the user is our enemy.
	 */
	isEnemy(username: string): boolean {
		if (settings.get('treatNonAlliesAsEnemies')) return !this.isAlly(username);
		if (this.isNpc(username)) return true;

		return this.enemies.includes(username);
	}

	isNpc(username: string): boolean {
		if (username === 'Invader') return true;
		if (username === 'Source Keeper') return true;
		if (username === SYSTEM_USERNAME) return true;

		return false;
	}
}
