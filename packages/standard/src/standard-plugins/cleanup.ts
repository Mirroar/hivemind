/* global RawMemory */

import cache from '@hivemind-bot/core/utils/cache';
import container from '@hivemind-bot/core/utils/container';
import hivemind from '@hivemind-bot/core/hivemind';
import {getRoomIntel} from '../room-intel';
import type {RoomIntelMemory} from '../room-intel';
import type {PlayerIntelMemory} from '../player-intel';
import type {RoomPlannerMemory} from '../room/planner/room-planner';

interface DeprecatedRoomMemory extends RoomMemory {
	bays: unknown;
	minerals: unknown;
	remoteHarvesting: unknown;
	roomPlan: unknown;
	sources: unknown;
	spawns: unknown;
	structureCache: unknown;
	inactiveStructures: unknown;
}

/**
 * Periodically deletes unused data from memory.
 */
export function runCleanup() {
	const roomStatus = container.get('RoomStatus');

	// Periodically clean creep memory.
	if (Game.time % 320 === 7) {
		for (const name in Memory.creeps) {
			if (!Game.creeps[name]) {
				delete Memory.creeps[name];
			}
		}
	}

	// Periodically clean flag memory.
	if (Game.time % 1000 === 725) {
		for (const flagName in Memory.flags) {
			if (!Game.flags[flagName]) {
				delete Memory.flags[flagName];
			}
		}
	}

	// Check if memory is getting too bloated.
	const usedMemory = RawMemory.get().length;
	if (Game.time % 7836 === 0 || usedMemory > 2_000_000) {
		const currentScoutDistance = Memory.hivemind.maxScoutDistance || 7;
		if (usedMemory > 1_800_000 && currentScoutDistance > 2) {
			Memory.hivemind.maxScoutDistance = currentScoutDistance - 1;
			for (const roomName of roomStatus.getAllKnownRooms()) {
				if (roomStatus.getDistanceToOrigin(roomName) > Memory.hivemind.maxScoutDistance) {
					delete Memory.rooms[roomName];
					roomStatus.deleteRoom(roomName);
				}
			}
		}
		else if (usedMemory < 1_500_000 && currentScoutDistance < 10) {
			Memory.hivemind.maxScoutDistance = currentScoutDistance + 1;
		}
	}

	// Periodically clean old room memory.
	if (Game.time % 3738 === 2100 && hivemind.segmentMemory.isReady()) {
		cleanupRoomMemory();
	}

	// Periodically clean old squad memory.
	if (Game.time % 548 === 3) {
		cleanupSquadMemory();
	}

	// Periodically garbage collect in caches.
	if (Game.time % 253 === 0) {
		cache.collectGarbage();
		cache.collectGarbage(Memory);
	}

	// Periodically clear old trade routes.
	if (Game.time % 453 === 0) {
		cleanupTradeRoutes();
	}

	// Periodically clean nav mesh memory.
	if (Game.time % 5432 === 0) {
		container.get('NavMesh').cleanMemory();
	}

	// Periodically clean memory that is no longer needed.
	if (Game.time % 1234 === 56) {
		_.each(Memory.rooms, (roomMemory: DeprecatedRoomMemory) => {
			delete roomMemory.bays;
			delete roomMemory.minerals;
			delete roomMemory.remoteHarvesting;
			delete roomMemory.roomPlan;
			delete roomMemory.sources;
			delete roomMemory.spawns;
			delete roomMemory.structureCache;
			delete roomMemory.inactiveStructures;
		});
	}

	if (Game.time % 3625 == 0 && hivemind.segmentMemory.isReady()) {
		cleanupSegmentMemory();
	}
}

function cleanupRoomMemory() {
	let count = 0;
	_.each(Memory.rooms, (memory, roomName) => {
		if (getRoomIntel(roomName).getAge() > 100_000) {
			delete Memory.rooms[roomName];
			count++;
		}

		if (memory.observeTargets && !Game.rooms[roomName]?.observer) {
			delete memory.observeTargets;
		}
	});

	if (count > 0) {
		hivemind.log('main').debug('Pruned old memory for', count, 'rooms.');
	}
}

function cleanupSquadMemory() {
	_.each(Memory.squads, (memory, squadName) => {
		// Only delete if squad can't be spawned.
		if (memory.spawnRoom && Game.rooms[memory.spawnRoom]) return;

		// Don't delete inter-shard squad that can't have a spawn room.
		if (squadName === 'interShardExpansion') return;

		// Only delete if there are no creeps belonging to this squad.
		if (_.size(_.filter(Game.creeps, creep => creep.memory.squadName === squadName)) > 0) return;

		delete Memory.squads[squadName];
	});
}

function cleanupTradeRoutes() {
	for (const routeName in Memory.tradeRoutes) {
		const route = Memory.tradeRoutes[routeName];
		if (route.active) continue;

		if (_.any(Game.creepsByRole?.mule || [], (creep: MuleCreep) => creep.memory.route === routeName)) continue;

		delete Memory.tradeRoutes[routeName];
	}
}

function cleanupSegmentMemory() {
	// Clean old entries from remote path manager from segment memory.
	hivemind.segmentMemory.each<RemotePathMemory>('remotePath:', (key, memory) => {
		if (Game.time - (memory.generated || 0) > 10_000) hivemind.segmentMemory.delete(key);
	});

	// Periodically clean old room intel from segment memory.
	hivemind.segmentMemory.each<RoomIntelMemory>('intel:', (key, memory) => {
		if (Game.time - (memory.lastScan || 0) > 100_000) hivemind.segmentMemory.delete(key);
	});

	// Periodically clean old player intel from segment memory.
	hivemind.segmentMemory.each<PlayerIntelMemory>('u-intel:', (key, memory) => {
		if (Game.time - (memory.lastSeen || 0) > 100_000) hivemind.segmentMemory.delete(key);
	});

	// Periodically clean old room planner from segment memory.
	hivemind.segmentMemory.each<RoomPlannerMemory>('planner:', (key, memory) => {
		const roomName = key.slice(8);
		const isMyRoom = Game.rooms[roomName] && Game.rooms[roomName].isMine();
		if (!isMyRoom || Game.time - (memory.lastRun || 0) > 10_000) hivemind.segmentMemory.delete(key);
	});

	// Periodically clean old room plans from segment memory.
	hivemind.segmentMemory.each('room-plan:', key => {
		const roomName = key.slice(10);
		const isMyRoom = Game.rooms[roomName] && Game.rooms[roomName].isMine();
		if (!isMyRoom) hivemind.segmentMemory.delete(key);
	});
}

/**
 * Shows the current report and process debug information.
 */
export function showDebug() {
	const reportManager = container.get('ReportManager');
	reportManager.visualizeCurrentReport();

	if ((Memory.hivemind.showProcessDebug || 0) > 0) {
		Memory.hivemind.showProcessDebug--;
		hivemind.drawProcessDebug();
	}
}

