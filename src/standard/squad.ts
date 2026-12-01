import {encodePosition, decodePosition} from './utils/serialization';
import {Squad as SquadInterface} from './manager.squad';

declare global {
	namespace NodeJS {
		interface Global {
			Squad: typeof Squad;
		}
	}

	type CivilianSpecialization = 'harvester' | 'transporter' | 'builder' | 'remoteHarvester' | 'relayHauler';

	interface SquadMemory {
		composition: Partial<Record<SquadUnitType, number>>;
		civilianCounts?: Partial<Record<CivilianSpecialization, number>>;
		spawnRoom?: string;
		targetPos?: string;
		/** When true, an external system manages spawning for this squad and built-in spawn roles will skip it. */
		externallyManaged?: boolean;
	}
}

export default class Squad implements SquadInterface {
	name: string;
	memory: SquadMemory;

	/**
	 * Squads are sets of creeps spawned in a single room.
	 * @constructor
	 *
	 * @param {string}squadName
	 *   Identifier of this squad for memory.
	 */
	constructor(squadName: string) {
		this.name = squadName;

		if (!Memory.squads) {
			Memory.squads = {};
		}

		if (!Memory.squads[squadName]) {
			Memory.squads[squadName] = {
				composition: {},
			};
		}

		this.memory = Memory.squads[squadName];
	}

	getName(): string {
		return this.name;
	}

	/**
	 * Adds one unit of a certain type to the squad's composition.
	 *
	 * @param {string} unitType
	 *   Type identifier of the unit to add.
	 *
	 * @return {number}
	 *   New amount of units of the specified type in the squad.
	 */
	addUnit(unitType: SquadUnitType): number {
		if (!this.memory.composition[unitType]) {
			this.memory.composition[unitType] = 0;
		}

		this.memory.composition[unitType]++;

		return this.memory.composition[unitType];
	}

	/**
	 * Removes one unit of a certain type from the squad's composition.
	 *
	 * @param {string} unitType
	 *   Type identifier of the unit to remove.
	 *
	 * @return {number}
	 *   New amount of units of the specified type in the squad.
	 */
	removeUnit(unitType: SquadUnitType): number {
		if (!this.memory.composition[unitType]) {
			return 0;
		}

		this.memory.composition[unitType]--;

		return this.memory.composition[unitType];
	}

	/**
	 * Set the number of requested units of a certain type.
	 *
	 * @param {string} unitType
	 *   Type identifier of the unit to modify.
	 * @param {number} count
	 *   Number of units of the chosen type that should be in this squad.
	 */
	setUnitCount(unitType: SquadUnitType, count: number) {
		this.memory.composition[unitType] = count;
	}

	getUnitCount(unitType: SquadUnitType) {
		return this.memory.composition[unitType] || 0;
	}

	getComposition(): Partial<Record<SquadUnitType, number>> {
		return this.memory.composition;
	}

	/**
	 * Sets the number of requested civilian creeps of a given specialization.
	 *
	 * @param {CivilianSpecialization} type
	 *   The specialization to set the count for.
	 * @param {number} count
	 *   Number of civilians of this specialization that should be in this squad.
	 */
	setCivilianCount(type: CivilianSpecialization, count: number) {
		if (!this.memory.civilianCounts) this.memory.civilianCounts = {};
		this.memory.civilianCounts[type] = count;
	}

	getCivilianCount(type: CivilianSpecialization): number {
		return this.memory.civilianCounts?.[type] ?? 0;
	}

	/**
	 * Clears all registered units for this squad.
	 */
	clearUnits() {
		this.memory.composition = {};
		delete this.memory.civilianCounts;
	}

	/**
	 * Stops spawning units and removes a squad completely.
	 */
	disband() {
		this.clearUnits();
		this.setSpawn(null);
		this.setTarget(null);
		// @todo Recycle units, then clear memory.
	}

	/**
	 * Gets current squad orders with priorities.
	 *
	 * @return {Array}
	 *   An array of objects containing squad orders.
	 */
	getOrders() {
		// @todo This is really not used anymore.
		// Check if there is a target for this squad.
		const targetPos = this.getTarget();
		if (!targetPos) return [];

		return [{
			priority: 5,
			weight: 0,
			target: encodePosition(targetPos),
		}];
	}

	/**
	 * Orders squad to spawn in the given room.
	 *
	 * @param {string} roomName
	 *   Name of the room to spawn in.
	 */
	setSpawn(roomName: string) {
		this.memory.spawnRoom = roomName;
	}

	/**
	 * Determines which room the squad is set to spawn in.
	 *
	 * @return {string}
	 *   Name of the room the squad spawns in.
	 */
	getSpawn(): string {
		return this.memory.spawnRoom;
	}

	/**
	 * Orders squad to move toward the given position.
	 *
	 * @param {RoomPosition} targetPos
	 *   Position the squad is supposed to move to.
	 */
	setTarget(targetPos: RoomPosition) {
		if (targetPos) {
			this.memory.targetPos = encodePosition(targetPos);
		}
		else {
			delete this.memory.targetPos;
		}
	}

	/**
	 * Marks this squad as externally managed, causing built-in spawn roles to skip it.
	 */
	setExternallyManaged(value: boolean) {
		if (value) {
			this.memory.externallyManaged = true;
		}
		else {
			delete this.memory.externallyManaged;
		}
	}

	/**
	 * Returns whether this squad is managed by an external system.
	 */
	isExternallyManaged(): boolean {
		return this.memory.externallyManaged === true;
	}

	/**
	 * Determines which room position the squad is currently targeting.
	 *
	 * @return {RoomPosition}
	 *   Position the squad is supposed to move to.
	 */
	getTarget(): RoomPosition {
		if (this.memory.targetPos) {
			return decodePosition(this.memory.targetPos);
		}

		return null;
	}
}

global.Squad = Squad;
