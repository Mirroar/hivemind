/* global PathFinder Room RoomPosition CREEP_LIFE_TIME FIND_MY_CREEPS
TERRAIN_MASK_WALL STRUCTURE_ROAD FIND_CONSTRUCTION_SITES STRUCTURE_RAMPART */

import cache from '@hivemind-bot/core/utils/cache';
import container from '@hivemind-bot/core/utils/container';
import Process from '@hivemind-bot/core/process/process';
import hivemind from '@hivemind-bot/core/hivemind';
import interShard from '../../intershard';
import NavMesh from '../../utils/nav-mesh';
import RoomStatus from '../../room/room-status';
import settings from '@hivemind-bot/core/settings-manager';
import SquadManager from '../../manager.squad';
import stats from '@hivemind-bot/core/utils/stats';
import {getUsername} from '@hivemind-bot/core/utils/account';
import {getRoomIntel} from '../../room-intel';

interface ExpansionTarget {
	roomName: string;
	spawnRoom: string;
	expansionScore: number;
}

type ExpandProcessMemory = {
	started?: number;
	claimed?: number;
	currentTarget: {
		roomName: string;
		supportingRooms: string[];
		spawnRoom: string;
	};
	pathBlocked: number;
	evacuatingRoom: {
		name: string;
		cooldown: number;
	};
	failedExpansions: Array<{
		roomName: string;
		time: number;
	}>;
};

declare global {
	interface StrategyMemory {
		expand?: ExpandProcessMemory;
	}

	namespace NodeJS {
		interface Global {
			ExpandProcess: typeof ExpandProcess;
		}
	}
}

let lastCleanup = 0;

let expansionTargetScoringProgress: {
	rooms: Record<string, boolean>;
	bestTarget: ExpansionTarget;
};

export default class ExpandProcess extends Process {
	memory: ExpandProcessMemory;
	navMesh: NavMesh;
	roomStatus: RoomStatus;
	squadManager: SquadManager;

	/**
	 * Chooses rooms for expansion and sends creeps there.
	 * @constructor
	 *
	 * @param {object} parameters
	 *   Options on how to run this process.
	 */
	constructor(parameters: ProcessParameters) {
		super(parameters);

		if (!Memory.strategy) {
			Memory.strategy = {};
		}

		if (!Memory.strategy.expand) {
			Memory.strategy.expand = {} as ExpandProcessMemory;
		}

		this.memory = Memory.strategy.expand;
		this.navMesh = container.get('NavMesh');
		this.roomStatus = container.get('RoomStatus');
		this.squadManager = container.get('SquadManager');
	}

	/**
	 * Sends a squad for expanding to a new room if GCL and CPU allow.
	 */
	run() {
		// We probably can't expect to expand earlier than 100 ticks into the game.
		if (!stats.getStat('cpu_total', 1000)) return;

		Memory.hivemind.canExpand = false;
		if (!this.memory.currentTarget && this.mayExpand()) {
			Memory.hivemind.canExpand = true;
			this.chooseNewExpansionTarget();
		}

		this.manageCurrentExpansion();
		this.abandonWeakRooms();
		this.abandonStripmines();

		this.manageEvacuation();
		this.cleanupMemory();
	}

	getCpuStats() {
		const harvestRooms = Memory.strategy.remoteHarvesting ? Memory.strategy.remoteHarvesting.currentCount : 0;

		// If we have many rooms with remote harvesting, be a bit more lenient
		// on CPU cap for claiming a new room. Remote harvesting can always be
		// dialed back to the most efficient rooms to save CPU.
		const cpuLimit = harvestRooms < 5 ? 0.8 : 1;
		const shortTermCpuUsage = stats.getStat('cpu_total', 1000) / Game.cpu.limit;
		const longTermCpuUsage = stats.getStat('cpu_total', 10_000) ? stats.getStat('cpu_total', 10_000) / Game.cpu.limit : shortTermCpuUsage;

		return {cpuLimit, shortTermCpuUsage, longTermCpuUsage};
	}

	mayExpand(): boolean {
		const ownedRooms = interShard.getTotalOwnedRooms();
		const hasFreeControlLevels = ownedRooms < Game.gcl.level;
		const maxRooms = settings.get('maxOwnedRooms');
		const shardMemory = interShard.getLocalMemory();
		const mayHaveMoreRooms = !maxRooms || (shardMemory.info && shardMemory.info.ownedRooms < maxRooms);

		const cpuStats = this.getCpuStats();

		return hasFreeControlLevels
			&& mayHaveMoreRooms
			&& cpuStats.shortTermCpuUsage < cpuStats.cpuLimit
			&& cpuStats.longTermCpuUsage < cpuStats.cpuLimit;
	}

	/**
	 * Chooses a new target room to expand to.
	 */
	chooseNewExpansionTarget() {
		if (!hivemind.segmentMemory.isReady()) return;

		// If the user has specified a prioritized list of expansion targets, use
		// the next available and unclaimed room from that list.
		const targetList = settings.get('expansionTargets');
		if (targetList && targetList.length > 0) {
			for (const roomName of targetList) {
				const roomFilter = settings.get('expansionRoomFilter');
				if (roomFilter && !roomFilter(roomName)) continue;

				const roomIntel = getRoomIntel(roomName);
				if (roomIntel.isOwned()) continue;
				if (Game.rooms[roomName] && Game.rooms[roomName].isMine()) continue;

				const bestSpawn = this.findClosestSpawn(roomName);
				if (!bestSpawn) continue;

				this.startExpansion({spawnRoom: bestSpawn, roomName, expansionScore: 1});
				return;
			}

			// All listed targets are already claimed or unreachable; fall through
			// to automatic scoring below.
		}

		// Choose a room to expand to.
		let bestTarget: ExpansionTarget;
		let modifiedBestExpansionScore: number;
		const startTime = Game.cpu.getUsed();
		if (expansionTargetScoringProgress) {
			bestTarget = expansionTargetScoringProgress.bestTarget;
			if (bestTarget) modifiedBestExpansionScore = this.getModifiedExpansionScore(bestTarget.roomName, bestTarget.expansionScore);
		}
		else {
			expansionTargetScoringProgress = {
				rooms: {},
				bestTarget: null,
			};
		}

		for (const roomName of this.roomStatus.getPotentialExpansionTargets()) {
			const roomFilter = settings.get('expansionRoomFilter');
			if (roomFilter && !roomFilter(roomName)) {
				expansionTargetScoringProgress.rooms[roomName] = true;
				continue;
			}

			if (Game.cpu.getUsed() - startTime >= settings.get('maxExpansionCpuPerTick')) {
				// Don't spend more than configured cpu amount trying to find
				// a target each tick.
				hivemind.log('strategy').debug('Suspended trying to find expansion target.', _.size(expansionTargetScoringProgress.rooms), '/', this.roomStatus.getPotentialExpansionTargets().length, 'rooms checked so far.');
				hivemind.log('strategy').debug('Current best target:', bestTarget ? bestTarget.roomName : 'N/A', '@', bestTarget ? modifiedBestExpansionScore : 'N/A');
				return;
			}

			if (expansionTargetScoringProgress.rooms[roomName]) continue;

			const roomIntel = getRoomIntel(roomName);
			if (roomIntel.isOwned()) continue;

			expansionTargetScoringProgress.rooms[roomName] = true;
			const expansionScore = this.roomStatus.getExpansionScore(roomName) || 0;
			if (expansionScore === 0) continue;

			const modifiedExpansionScore = this.getModifiedExpansionScore(roomName, expansionScore);
			if (bestTarget && modifiedBestExpansionScore >= modifiedExpansionScore) continue;
			if (Game.rooms[roomName] && Game.rooms[roomName].isMine()) continue;

			// Don't try to expand to a room that can't be reached safely.
			const bestSpawn = this.findClosestSpawn(roomName);
			if (!bestSpawn) continue;

			bestTarget = {spawnRoom: bestSpawn, roomName, expansionScore};
			modifiedBestExpansionScore = modifiedExpansionScore;
			expansionTargetScoringProgress.bestTarget = bestTarget;
		}

		if (bestTarget) {
			expansionTargetScoringProgress = null;
			this.startExpansion(bestTarget);
		}
	}

	/**
	 * Gets the modified expansion score for a room.
	 *
	 * This takes into account failed expansion attempts in close proximity to
	 * the target room.
	 */
	getModifiedExpansionScore(roomName: string, expansionScore: number): number {
		let score = expansionScore;

		for (const failedAttempt of this.memory.failedExpansions || []) {
			const distance = Game.map.getRoomLinearDistance(roomName, failedAttempt.roomName);
			let multiplier = 1;
			const elapsedTicks = Game.time - failedAttempt.time;
			if (elapsedTicks > 1_000_000) continue;
			if (elapsedTicks > 100_000) multiplier = 1 - ((elapsedTicks - 100_000) / 900_000);

			if (distance === 0) score -= multiplier;
			else if (distance < 6) score -= multiplier / (distance + 1);
		}

		return score;
	}

	/**
	 * Starts expanding to a given room.
	 *
	 * @param {object} roomInfo
	 *   Scout information of the room to expand to.
	 */
	startExpansion(roomInfo) {
		this.memory.currentTarget = roomInfo;

		this.manageStripmines(roomInfo.roomName);

		// Spawn expansion squad at origin.
		const squad = this.squadManager.getOrCreateSquad('expand');
		squad.setSpawn(roomInfo.spawnRoom);

		// Send to target room.
		squad.setTarget(new RoomPosition(25, 25, roomInfo.roomName));
		squad.clearUnits();
		squad.setUnitCount('brawler', 1);
		squad.setUnitCount('singleClaim', 1);
		// Send 2 harvesters, 1 transporter, and 2 builders as specialized civilians.
		squad.setUnitCount('builder', 5);
		squad.setCivilianCount('harvester', 2);
		squad.setCivilianCount('transporter', 1);
		squad.setCivilianCount('builder', 2);
		this.memory.started = Game.time;

		hivemind.log('strategy').notify('🏴 Started expanding to ' + roomInfo.roomName);
	}

	manageStripmines(roomName: string) {
		const maxMines = 0; // Math.floor((Game.myRooms.length + 1) / 3);
		const totalMines = _.filter(Game.myRooms, room => room.isStripmine()).length;

		if (totalMines < maxMines) {
			Memory.rooms[roomName].isStripmine = true;
		}
	}

	/**
	 * Determines if the current expansion needs brawlers for protection.
	 *
	 * We don't need military support when safemode keeps the room safe:
	 * either it is active for at least 1000 more ticks, or one is available
	 * with no cooldown and no other room is currently safemoded.
	 */
	needsMilitarySupport(): boolean {
		const info = this.memory.currentTarget;
		if (!info) return false;

		const room = Game.rooms[info.roomName];
		if (!room) return true;

		// Safemode is active and will last long enough.
		if (room.controller?.safeMode >= 1000) return false;

		// A safemode is available, can be activated, and no other room is blocking it.
		if (
			room.controller?.safeModeAvailable > 0
			&& !room.defense.hasSafeModeCooldown()
			&& !room.defense.isAnyRoomSafeModed()
		) return false;

		return true;
	}

	/**
	 * Manages getting an expansion up and running.
	 */
	manageCurrentExpansion() {
		if (!this.memory.currentTarget) return;

		this.manageExpansionSupport();

		const info = this.memory.currentTarget;
		const squad = this.squadManager.getOrCreateSquad('expand');
		squad.setUnitCount('brawler', this.needsMilitarySupport() ? 1 : 0);

		this.checkAccessPath();

		if (Game.rooms[info.roomName]) {
			// @todo If path to controller is blocked, send dismantlers to dismantle
			// blocking buildings, or construct a tunnel to the controller.

			const room = Game.rooms[info.roomName];
			squad.setTarget(room.controller.pos);

			if (room.controller.my) {
				if (!this.memory.claimed) {
					// Remove claimer from composition once room has been claimed.
					this.memory.claimed = Game.time;
					squad.setUnitCount('singleClaim', 0);
					squad.setUnitCount('claimer', 0);
				}

				if (room.controller.level >= 3 && (room.structuresByType[STRUCTURE_EXTENSION] || []).length >= 10) {
					// Room has enough extensions to generate its own energy; switch to
					// remote harvesters and relay haulers for external energy import.
					squad.setUnitCount('builder', 6);
					squad.setCivilianCount('harvester', 0);
					squad.setCivilianCount('transporter', 0);
					squad.setCivilianCount('remoteHarvester', 2);
					squad.setCivilianCount('relayHauler', 2);
				}

				if (room.controller.level > 3 && room.storage) {
					// Room has RCL 4 and a storage, it can fend for itself now. Success!
					this.stopExpansion();
					return;
				}
			}
			else {
				if (room.controller.reservation && room.controller.reservation.username !== getUsername() && room.controller.reservation.ticksToEnd > 100) {
					squad.setUnitCount('singleClaim', 0);
					squad.setUnitCount('claimer', Math.ceil(room.controller.reservation.ticksToEnd / 2000));
				}
				else {
					squad.setUnitCount('singleClaim', 1);
					squad.setUnitCount('claimer', 0);
				}

				this.checkClaimPath();
			}
		}

		if (this.hasExpansionFailed()) {
			this.recordFailedExpansion();
			this.stopExpansion();
		}
	}

	/**
	 * Determines if the current expansion effort has failed.
	 */
	hasExpansionFailed(): boolean {
		// Abort if claiming takes too long.
		// @todo And we don't have anything to dismantle in the way of the controller.
		if (!this.memory.claimed && Game.time - this.memory.started > 5 * CREEP_LIFE_TIME) return true;

		// If a lot of time has passed after claiming, let the room fend for itself
		// anyways, either it will be lost or fix itself.
		if (this.memory.claimed && Game.time - this.memory.claimed > 20 * CREEP_LIFE_TIME) return true;

		// If we lose control of the room, there's been a problem.
		const room = Game.rooms[this.memory.currentTarget.roomName];
		if (this.memory.claimed && (!room || !room.controller.my)) return true;

		// @todo Think about any more cases we need to cover.
		return false;
	}

	/**
	 * Keeps track of failes expansions so the next expansion goes somewhere else.
	 */
	recordFailedExpansion() {
		const roomName = this.memory.currentTarget.roomName;
		if (!this.memory.failedExpansions) this.memory.failedExpansions = [];

		this.memory.failedExpansions.push({
			roomName,
			time: Game.time,
		});

		hivemind.log('strategy').notify('💀 Expanding to ' + roomName + ' has failed. A new target will be chosen soon.');
	}

	/**
	 * Stops current expansion plans by disbanding all related squads.
	 */
	stopExpansion() {
		const roomName = this.memory.currentTarget.roomName;
		const squad = this.squadManager.getSquad('expand');
		if (squad) {
			squad.disband();
		}

		_.each(this.squadManager.getAllSquads(), (squad, squadName) => {
			if (squadName.startsWith('expandSupport.' + roomName)) {
				squad.disband();
			}
		});

		delete this.memory.currentTarget;
		delete this.memory.started;
		delete this.memory.claimed;
		delete this.memory.pathBlocked;
	}

	/**
	 * Sends extra builders from rooms in range so the room is self-sufficient sooner.
	 */
	manageExpansionSupport() {
		const info = this.memory.currentTarget;
		if (!info) return;

		const activeSquads = {};
		info.supportingRooms = [];

		const needsMilitary = this.needsMilitarySupport();
		let militarySupportSquads = 0;

		// @todo Start with closest rooms first.
		const reachableFromExpansion = this.navMesh.getReachableRooms(info.roomName, 15);
		for (const room of Game.myRooms) {
			// 5 Support squads max.
			if (_.size(activeSquads) >= 5) break;

			if (room.controller.level < 4) continue;
			if ((room.structuresByType[STRUCTURE_SPAWN] || []).length === 0) continue;
			if (room.name === info.spawnRoom || room.name === info.roomName) continue;
			if (room.getEffectiveAvailableEnergy() < 50_000) continue;
			if (!reachableFromExpansion.has(room.name)) continue;

			const squadName = 'expandSupport.' + info.roomName + '.' + room.name;
			const supportSquad = this.squadManager.getOrCreateSquad(squadName);
			supportSquad.setSpawn(room.name);
			supportSquad.setTarget(new RoomPosition(25, 25, info.roomName));
			supportSquad.clearUnits();
			// Only the first support squad sends a brawler, and only when military support is needed.
			const sendBrawler = needsMilitary && militarySupportSquads === 0;
			supportSquad.setUnitCount('brawler', sendBrawler ? 1 : 0);
			if (sendBrawler) militarySupportSquads++;
			// Add a remote harvester and relay hauler to extract energy from rooms
			// neighboring the expansion target. The relay hauler brings energy back
			// to this support room, boosting its spawn capacity.
			supportSquad.setUnitCount('builder', 2);
			supportSquad.setCivilianCount('remoteHarvester', 1);
			supportSquad.setCivilianCount('relayHauler', 1);
			// Sometimes add a claim creep if main squad has problems claiming the room.
			if (Math.random() < 0.05 && !this.memory.claimed) {
				supportSquad.setUnitCount('singleClaim', 1);
			}

			info.supportingRooms.push(room.name);
			activeSquads[squadName] = true;
		}

		// Remove support squads from older rooms.
		// @todo This should no longer be necessary when the code in stopExpansion
		// works reliably.
		_.each(this.squadManager.getAllSquads(), (squad, squadName) => {
			if (squadName.startsWith('expandSupport.') && !activeSquads[squadName]) {
				squad.disband();
			}
		});
	}

	/**
	 * Checks if creeps can reach the room's controller, builds tunnels otherwise.
	 */
	checkClaimPath() {
		const info = this.memory.currentTarget;
		if (!info) return;

		const room = Game.rooms[info.roomName];
		const creeps = room.find(FIND_MY_CREEPS);

		const matrix = new PathFinder.CostMatrix();
		const terrain = new Room.Terrain(info.roomName);

		for (let x = 0; x < 50; x++) {
			for (let y = 0; y < 50; y++) {
				if (terrain.get(x, y) === TERRAIN_MASK_WALL) {
					matrix.set(x, y, 255);
				}
				else {
					matrix.set(x, y, 1);
				}
			}
		}

		const roads = room.structuresByType[STRUCTURE_ROAD] || [];
		for (const road of roads) {
			matrix.set(road.pos.x, road.pos.y, 1);
		}

		// Treat road sites as walkable so we don't calculate multiple tunnel paths.
		const roadSites = room.find(FIND_CONSTRUCTION_SITES, {
			filter: s => s.structureType === STRUCTURE_ROAD,
		});
		for (const site of roadSites) {
			matrix.set(site.pos.x, site.pos.y, 1);
		}

		const blockingStructures = _.filter(room.structures, s => !s.isWalkable());
		for (const structure of blockingStructures) {
			matrix.set(structure.pos.x, structure.pos.y, 255);
		}

		for (const creep of creeps) {
			const path = PathFinder.search(creep.pos, [{pos: room.controller.pos, range: 1}], {
				maxRooms: 1,
				plainCost: 1,
				swampCost: 1,
				roomCallback: roomName => {
					if (room.name !== roomName) return false;
					return matrix;
				},
			});

			// If creep can reach controller, everything is fine.
			if (!path.incomplete) break;

			// Find a new path that is allowed to go through walls, for
			// us to build tunnels.
			for (let x = 0; x < 50; x++) {
				for (let y = 0; y < 50; y++) {
					if (terrain.get(x, y) === TERRAIN_MASK_WALL && matrix.get(x, y) > 50) {
						matrix.set(x, y, 50);
					}
				}
			}

			const tunnelPath = PathFinder.search(creep.pos, [{pos: room.controller.pos, range: 1}], {
				maxRooms: 1,
				plainCost: 1,
				swampCost: 1,
				roomCallback: roomName => {
					if (room.name !== roomName) return false;
					return matrix;
				},
			});

			if (tunnelPath.incomplete) {
				// @todo Abort expansion or dismantle structures?
			}
			else {
				// Build tunnels.
				for (const pos of tunnelPath.path) {
					if (terrain.get(pos.x, pos.y) === TERRAIN_MASK_WALL) {
						pos.createConstructionSite(STRUCTURE_ROAD);
					}
				}

				// One path is enough.
				break;
			}
		}
	}

	/**
	 * Checks if there is a safe path to the current expansion for spawned creeps.
	 */
	checkAccessPath() {
		const info = this.memory.currentTarget;
		if (!info) return;

		const originRoom = Game.rooms[info.spawnRoom];
		if (originRoom) {
			const path = this.navMesh.findPath(new RoomPosition(25, 25, originRoom.name), new RoomPosition(25, 25, info.roomName), {maxPathLength: 500});
			if (!path || path.incomplete) {
				// Path is too long, claimers might not even reach.
				if (!this.memory.pathBlocked) {
					this.memory.pathBlocked = Game.time;
				}
			}
			else {
				// Everything is fine (again).
				delete this.memory.pathBlocked;
			}
		}

		if (!originRoom || (this.memory.pathBlocked && Game.time - this.memory.pathBlocked > 5 * CREEP_LIFE_TIME)) {
			const newOrigin = this.findClosestSpawn(info.roomName);
			const squad = this.squadManager.getOrCreateSquad('expand');
			if (newOrigin) {
				info.spawnRoom = newOrigin;
				squad.setSpawn(newOrigin);
			}
			else {
				// No good spawn location available. Stop expanding, choose new target later.
				this.stopExpansion();
			}
		}
	}

	/**
	 * Finds the closest valid spawn location for an expansion.
	 *
	 * @param {string} targetRoom
	 *   Name of the room we're expanding to.
	 *
	 * @return {string}
	 *   Name of the room to spawn from.
	 */
	findClosestSpawn(targetRoom: string): string {
		let bestRoom = null;
		let bestLength = 0;
		for (const room of Game.myRooms) {
			if (room.controller.level < 4) continue;
			if (room.name === targetRoom) continue;
			if ((room.structuresByType[STRUCTURE_SPAWN] || []).length === 0) continue;

			const path = cache.inHeap('spawnPath:' + targetRoom + ':' + room.name, 1000, () => this.navMesh.findPath(new RoomPosition(25, 25, room.name), new RoomPosition(25, 25, targetRoom), {maxPathLength: 500}));
			if (!path || path.incomplete) continue;

			if (!bestRoom || bestLength > path.path.length) {
				bestRoom = room;
				bestLength = path.path.length;
			}
		}

		return bestRoom && bestRoom.name;
	}

	/**
	 * Decides if it's worth giving up a weak room in favor of a new expansion.
	 */
	abandonWeakRooms() {
		// Only abandon rooms if we aren't in the process of expanding.
		if (this.memory.currentTarget) return;

		// Only choose a new target if we aren't already relocating.
		if (this.memory.evacuatingRoom) return;

		// Don't give up rooms if we have less than the minimum number of owned rooms.
		if (Game.myRooms.length <= settings.get('minOwnedRooms')) return;

		// Only give up a room if we need more CPU or have too many rooms allocated.
		if (Game.myRooms.length <= (settings.get('maxOwnedRooms') ?? Infinity)) {
			const cpuStats = this.getCpuStats();
			if (cpuStats.shortTermCpuUsage < cpuStats.cpuLimit) return;
			if (cpuStats.longTermCpuUsage < cpuStats.cpuLimit) return;
		}

		// @todo Take into account better expansions on other shards.
		// We expect a minimal gain from giving up a room.
		const shardMemory = interShard.getLocalMemory();
		if (!shardMemory.info) return;
		if (shardMemory.info.ownedRooms && shardMemory.info.ownedRooms < 2) return;
		if (!shardMemory.info.rooms) return;
		if (!shardMemory.info.rooms.bestExpansion) return;
		if (!shardMemory.info.rooms.worstRoom) return;

		const hasBetterExpansion = shardMemory.info.rooms.bestExpansion.score - shardMemory.info.rooms.worstRoom.score >= 0.5;
		const maxRooms = settings.get('maxOwnedRooms');
		const hasTooManyRooms = maxRooms && shardMemory.info.ownedRooms > maxRooms;
		if (!hasBetterExpansion && !hasTooManyRooms) return;

		const roomName = shardMemory.info.rooms.worstRoom.name;
		if (!Game.rooms[roomName] || !Game.rooms[roomName].isMine()) return;

		Game.rooms[roomName].setEvacuating(true);
		this.memory.evacuatingRoom = {
			name: roomName,
			cooldown: null,
		};
		hivemind.log('strategy').notify('💀 Evacuating ' + roomName + ' to free up CPU cycles for expanding. Possible Target: ' + shardMemory.info.rooms.bestExpansion.name);
	}

	/**
	 * Decides if stripmines are finished and should be abandoned.
	 */
	abandonStripmines() {
		// Only choose a new target if we aren't already relocating.
		if (this.memory.evacuatingRoom) return;

		for (const room of Game.myRooms) {
			if (!room.isStripmine()) continue;
			if (!room.terminal) continue;
			if (_.some(room.minerals, mineral => mineral.mineralAmount > 0)) continue;

			room.setEvacuating(true);
			this.memory.evacuatingRoom = {
				name: room.name,
				cooldown: null,
			};
			hivemind.log('strategy').notify('💀 Evacuating ' + room.name + ' to mine another room instead.');
			return;
		}
	}

	/**
	 * Manages the room we are currently abandoning.
	 */
	manageEvacuation() {
		if (!this.memory.evacuatingRoom) return;

		const roomName = this.memory.evacuatingRoom.name;
		const room = Game.rooms[roomName];
		if (!room || !room.isMine()) {
			// We don't own this room anymore for some reason. Guess we're done.
			if (!this.memory.evacuatingRoom.cooldown) {
				// Start a cooldown timer of about 5000 ticks before considering
				// abandoning more (enough for creeps to despawn and CPU to normalize).
				this.memory.evacuatingRoom.cooldown = Game.time + 5000;
				delete this.memory.evacuatingRoom.name;
				return;
			}

			if (Game.time < this.memory.evacuatingRoom.cooldown) return;

			delete this.memory.evacuatingRoom;
			return;
		}

		// Storage needs to be emptied.
		if (room.storage && room.storage.store.getUsedCapacity() > 0) return;

		// Destroy nuker for some extra resources.
		// Make sure terminal is somewhat empty beforehand.
		if (room.nuker && room.terminal && room.terminal.store.getFreeCapacity() > room.nuker.store.getUsedCapacity(RESOURCE_ENERGY) * 0.9) {
			room.nuker.destroy();
			return;
		}

		// Terminal needs to be mostly empty and contain mostly energy.
		if (room.terminal && room.terminal.store.getUsedCapacity() > 10_000) return;
		if (room.terminal && room.terminal.store.getUsedCapacity() > 0 && room.terminal.store.getUsedCapacity(RESOURCE_ENERGY) / room.terminal.store.getUsedCapacity() < 0.8) return;

		const filledRuins = room.find(FIND_RUINS, {filter: ruin => ruin.store.getUsedCapacity() > 100});
		if (filledRuins?.length > 0) return;

		const droppedResources = room.find(FIND_DROPPED_RESOURCES, {filter: resource => resource.amount > 100 && resource.resourceType !== RESOURCE_ENERGY});
		if (droppedResources?.length > 0) return;

		// Alright, this is it, flipping the switch!
		if (room.controller.unclaim() === OK) {
			room.setEvacuating(false);
			for (const creep of room.find(FIND_MY_CREEPS)) {
				if (creep.memory.singleRoom === room.name) creep.suicide();
			}
		}
	}

	private cleanupMemory() {
		if (!hivemind.hasIntervalPassed(5000, lastCleanup)) return;
		lastCleanup = Game.time;

		if (!this.memory.failedExpansions) return;

		for (let i = this.memory.failedExpansions.length - 1; i >= 0; i--) {
			if (Game.time - this.memory.failedExpansions[i].time < 1_000_000) continue;

			this.memory.failedExpansions.splice(i, 1);
		}
	}
}
global.ExpandProcess = ExpandProcess;
