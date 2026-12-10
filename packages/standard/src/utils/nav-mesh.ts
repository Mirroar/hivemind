/* global PathFinder Room RoomPosition LEFT RIGHT TOP BOTTOM
TERRAIN_MASK_WALL STRUCTURE_KEEPER_LAIR */

import cache from '@hivemind-bot/core/utils/cache';
import hivemind from '@hivemind-bot/core/hivemind';
import {encodePosition, deserializePosition, serializeCoords} from './serialization';
import {getCostMatrix} from './cost-matrix';
import {getRoomIntel} from '../room-intel';
import {handleMapArea} from './map';
import { mark } from './spot-profiler';

declare global {
	interface Memory {
		nav: NavMemory;
	}
}

interface NavMemory {
	rooms: Record<string, {
		paths: Record<number, Record<number, number>>;
		gen: number;
		exits: Array<{
			id: number;
			center: number;
		}>;
		portals?: Array<{
			room: string;
			pos: number;
		}>;
		regions?: Array<{
			exits: number[];
			center: number;
		}>;
		/** True if this entry was generated without room visibility and may lack portal data. */
		provisional?: boolean;
	}>;
}

interface ExitInfo {
	id: number;
	center: number;
	vertical: boolean;
	offset: number;
	touched?: boolean;
}

interface RegionInfo {
	exits: number[];
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
	center: number;
}

interface NavMeshPathfindingEntry {
	exitId: number;
	pos: number;
	roomName: string;
	parent: NavMeshPathfindingEntry;
	pathLength: number;
	totalSteps: number;
	heuristic: number;
	portal: boolean;
	targetRoom?: string;
}

export default class NavMesh {
	memory: NavMemory;
	terrain: RoomTerrain;
	costMatrix: CostMatrix;
	exitLookup: Record<number, ExitInfo>;

	constructor() {
		if (!Memory.nav) {
			Memory.nav = {
				rooms: {},
			};
		}

		this.memory = Memory.nav;
	}

	/**
	 * (Re-)generates nav mesh info for a room.
	 *
	 * @param {String} roomName
	 *   Name of the target room.
	 */
	generateForRoom(roomName: string) {
		mark('navMesh.generateForRoom:' + roomName);
		// Mesh doesn't need to be updated very often.
		// @todo Allow forcing update for when we dismantle a structure.
		// Provisional entries (generated without vision) are always refreshed when we have vision.
		if (
			this.memory.rooms[roomName]?.paths
			&& !this.memory.rooms[roomName].provisional
			&& !hivemind.hasIntervalPassed(10_000, this.memory.rooms[roomName].gen)
		) return;

		// No need to update provisional data, ever.
		if (this.memory.rooms[roomName]?.provisional && !Game.rooms[roomName]) return;

		// No need to update specific data with provisional data.
		if (!Game.rooms[roomName] && this.memory.rooms[roomName] && !this.memory.rooms[roomName]?.provisional) return;

		// Rooms that cannot be queried (rooms at the edge of the world and
		// rooms that don't exist on this shard) have no exit information, and
		// there is no nav mesh for them.
		const roomExits = Game.map.describeExits(roomName);
		if (!roomExits) return;

		this.terrain = new Room.Terrain(roomName);
		this.costMatrix = getCostMatrix(roomName, {ignoreMilitary: true}).clone();
		const exits = this.getExitInfo(roomName, roomExits);
		const regions = this.getRegions(exits);
		const paths = this.getConnectingPaths(regions, roomName);
		// @todo If we want to be really specific, we should have the portals
		// separated by regions.
		const portals = this.getPortals(roomName);

		const exitMem: Array<{
			id: number;
			center: number;
		}> = [];
		for (const exit of exits) {
			const centerX = exit.vertical ? exit.offset : exit.center;
			const centerY = exit.vertical ? exit.center : exit.offset;
			exitMem.push({
				id: exit.id,
				center: serializeCoords(centerX, centerY),
			});
		}

		const regionMem: Array<{
			exits: number[];
			center: number;
		}> = [];
		for (const region of regions) {
			const centerX = region.center % 50;
			const centerY = Math.floor(region.center / 50);
			regionMem.push({
				exits: region.exits,
				center: serializeCoords(centerX, centerY),
			});
		}

		this.memory.rooms[roomName] = {
			gen: Game.time,
			exits: exitMem,
			paths,
			portals,
			provisional: !Game.rooms[roomName],
		};

		if (regions.length > 1) {
			this.memory.rooms[roomName].regions = regionMem;
		}
	}

	/**
	 * Detects groups of exit tiles in a room.
	 *
	 * @param {String} roomName
	 *   Name of the target room.
	 * @param {Object} roomExits
	 *   Exit information of the room, as returned by `Game.map.describeExits`.
	 *   Looked up automatically if not given.
	 *
	 * @return {Object[]}
	 *   An array of exit information objects.
	 */
	getExitInfo(roomName: string, roomExits: ExitsInformation = Game.map.describeExits(roomName)): ExitInfo[] {
		if (!roomExits) {
			// The room cannot be queried.
			return [];
		}

		const exits: ExitInfo[] = [
			...this.collectExitGroups(roomName, roomExits, LEFT, true, 0),
			...this.collectExitGroups(roomName, roomExits, RIGHT, true, 49),
			...this.collectExitGroups(roomName, roomExits, TOP, false, 0),
			...this.collectExitGroups(roomName, roomExits, BOTTOM, false, 49),
		];

		return exits;
	}

	collectExitGroups(roomName: string, roomExits: ExitsInformation, dir: DirectionConstant, vertical: boolean, offset: number): ExitInfo[] {
		const exits: ExitInfo[] = [];
		const isAvailable = this.isAvailableExitDirection(roomName, dir, roomExits);
		let groupId = 1;
		let currentStart: number = null;
		let nextId = (groupId++) + (10 * (dir - 1));
		for (let i = 1; i < 50; i++) {
			const x = vertical ? offset : i;
			const y = vertical ? i : offset;
			if (this.terrain.get(x, y) === TERRAIN_MASK_WALL || this.costMatrix.get(x, y) > 200) {
				if (currentStart && isAvailable) {
					// Commit end of the current exit group.
					exits.push({
						id: nextId,
						center: Math.floor((i + currentStart) / 2),
						vertical,
						offset,
					});
					currentStart = null;
					nextId = (groupId++) + (10 * (dir - 1));
				}

				continue;
			}

			if (!currentStart) {
				currentStart = i;
			}

			this.costMatrix.set(x, y, isAvailable ? (nextId + 100) : 255);
		}

		return exits;
	}

	isAvailableExitDirection(roomName: string, dir: DirectionConstant, roomExits: ExitsInformation = Game.map.describeExits(roomName)): boolean {
		if (!roomExits) {
			// The room cannot be queried.
			return false;
		}

		const otherRoomName = roomExits[dir];
		if (!otherRoomName) return false;

		// Rooms at the edge of the world cannot be queried. We can't path
		// through them, so we treat them as if there was no exit in that
		// direction.
		if (!Game.map.describeExits(otherRoomName)) return false;

		//return Game.map.getRoomStatus(otherRoomName).status === Game.map.getRoomStatus(roomName).status;
		return true;
	}

	getRegions(exits: ExitInfo[]): RegionInfo[] {
		this.exitLookup = {};
		for (const exit of exits) {
			this.exitLookup[exit.id] = exit;
		}

		const regions: RegionInfo[] = [];
		let region: RegionInfo = {
			exits: [],
			minX: 49,
			maxX: 0,
			minY: 49,
			maxY: 0,
			center: null,
		};
		let startPos = this.getUntouchedExit(region, exits);
		let firstRegionTile = startPos;
		while (startPos) {
			const openList = [startPos];

			while (openList.length > 0) {
				const currentPos = openList.pop();

				handleMapArea(currentPos % 50, Math.floor(currentPos / 50), (x, y) => {
					if (this.terrain.get(x, y) === TERRAIN_MASK_WALL) return;

					const matrixValue = this.costMatrix.get(x, y);
					if (matrixValue > 10) {
						if (matrixValue < 200 && this.exitLookup[matrixValue - 100] && !this.exitLookup[matrixValue - 100].touched) {
							this.exitLookup[matrixValue - 100].touched = true;
							region.exits.push(matrixValue - 100);
						}

						return;
					}

					this.costMatrix.set(x, y, 200 + regions.length);
					openList.push(x + (50 * y));
					if (region.minX > x) region.minX = x;
					if (region.maxX < x) region.maxX = x;
					if (region.minY > y) region.minY = y;
					if (region.maxY < y) region.maxY = y;
				});
			}

			const centerX = Math.floor((region.maxX + region.minX) / 2);
			const centerY = Math.floor((region.maxY + region.minY) / 2);
			// Try to find a tile close to calculated center that is part of the
			// region.
			if (this.costMatrix.get(centerX, centerY) === 200 + regions.length) {
				region.center = centerX + (50 * centerY);
			}

			let range = 1;
			while (!region.center && range < 25) {
				for (const coords of [
					[centerX + range, centerY],
					[centerX - range, centerY],
					[centerX, centerY + range],
					[centerX, centerY - range],
					[centerX + range, centerY + range],
					[centerX + range, centerY - range],
					[centerX - range, centerY + range],
					[centerX - range, centerY - range],
				]) {
					const x = coords[0];
					const y = coords[1];

					if (x < 0 || y < 0 || x > 49 || y > 49) continue;
					if (this.costMatrix.get(x, y) !== 200 + regions.length) continue;

					region.center = x + (50 * y);
					break;
				}

				range++;
			}

			if (!region.center) region.center = firstRegionTile;

			regions.push(region);
			region = {
				exits: [],
				minX: 49,
				maxX: 0,
				minY: 49,
				maxY: 0,
				center: null,
			};
			startPos = this.getUntouchedExit(region, exits);
			firstRegionTile = startPos;
		}

		return regions;
	}

	getUntouchedExit(region: RegionInfo, exits: ExitInfo[]): number {
		for (const exit of exits) {
			if (exit.touched) continue;

			exit.touched = true;
			region.exits.push(exit.id);
			const pos = exit.vertical ? exit.offset + (50 * exit.center) : exit.center + (50 * exit.offset);

			return pos;
		}

		return null;
	}

	getConnectingPaths(regions: RegionInfo[], roomName: string): Record<number, Record<number, number>> {
		const paths: Record<number, Record<number, number>> = {};
		const costMatrix = getCostMatrix(roomName, {ignoreMilitary: true});

		for (const region of regions) {
			this.addConnectingPathsForRegion(region, paths, roomName, costMatrix);
		}

		return paths;
	}

	addConnectingPathsForRegion(region: RegionInfo, paths: Record<number, Record<number, number>>, roomName: string, costMatrix: CostMatrix) {
		const centerXR = region.center % 50;
		const centerYR = Math.floor(region.center / 50);

		for (const exitId of region.exits) {
			const exit = this.exitLookup[exitId];
			const centerX = exit.vertical ? exit.offset : exit.center;
			const centerY = exit.vertical ? exit.center : exit.offset;

			const result = PathFinder.search(
				new RoomPosition(centerX, centerY, roomName),
				new RoomPosition(centerXR, centerYR, roomName),
				{
					roomCallback: () => costMatrix,
					maxRooms: 1,
				},
			);

			if (!result.incomplete) {
				if (!paths[exitId]) paths[exitId] = {};
				paths[exitId][0] = result.path.length;
			}

			for (const exitId2 of region.exits) {
				if (exitId === exitId2) continue;
				if (paths[exitId2] && paths[exitId2][exitId]) continue;

				const exit2 = this.exitLookup[exitId2];
				const centerX2 = exit2.vertical ? exit2.offset : exit2.center;
				const centerY2 = exit2.vertical ? exit2.center : exit2.offset;

				const result = PathFinder.search(
					new RoomPosition(centerX, centerY, roomName),
					new RoomPosition(centerX2, centerY2, roomName),
					{
						roomCallback: () => costMatrix,
						maxRooms: 1,
					},
				);

				if (!result.incomplete) {
					if (!paths[exitId]) paths[exitId] = {};
					paths[exitId][exitId2] = result.path.length;
				}
			}
		}
	}

	getPortals(roomName: string) {
		const room = Game.rooms[roomName];
		if (!room) return undefined;

		const portals: Record<string, {
			targetRoom: string;
			positions: RoomPosition[];
			totalX: number;
			totalY: number;
		}> = {};
		for (const portal of room.structuresByType[STRUCTURE_PORTAL] || []) {
			if ('shard' in portal.destination) continue;
			if (this.isPortalBlocked(room, portal.pos)) continue;

			if (!portals[portal.destination.roomName]) {
				portals[portal.destination.roomName] = {
					targetRoom: portal.destination.roomName,
					positions: [portal.pos],
					totalX: portal.pos.x,
					totalY: portal.pos.y,
				};
				continue;
			}

			portals[portal.destination.roomName].positions.push(portal.pos);
			portals[portal.destination.roomName].totalX += portal.pos.x;
			portals[portal.destination.roomName].totalY += portal.pos.y;
		}

		if (_.size(portals) === 0) return undefined;

		return _.map(portals, portal => {
			const pos = _.min(portal.positions, pos => pos.getRangeTo(
				Math.round(portal.totalX / portal.positions.length),
				Math.round(portal.totalY / portal.positions.length),
			));

			return {
				room: portal.targetRoom,
				pos: pos.x + (50 * pos.y),
			};
		});
	}

	isPortalBlocked(room: Room, pos: RoomPosition): boolean {
		let hasFreeSpace = false;
		this.terrain;

		handleMapArea(pos.x, pos.y, (x, y) => {
			if (this.terrain.get(x, y) === TERRAIN_MASK_WALL) return;
			if (this.costMatrix.get(x, y) >= 100) return;

			hasFreeSpace = true;
		});

		return hasFreeSpace;
	}

	estimateTravelTime(startPos: RoomPosition, endPos: RoomPosition): number {
		return cache.inHeap('travelTime:' + encodePosition(startPos) + ':' + encodePosition(endPos), 1000, () => {
			const result = this.findPath(startPos, endPos);
			if (result.incomplete) return null;

			return result.length;
		});
	}

	findPath(startPos: RoomPosition, endPos: RoomPosition, options?: {maxPathLength?: number; allowDanger?: boolean; maxCpu?: number}): {
		path?: RoomPosition[];
		length?: number;
		incomplete: boolean;
	} {
		mark('navMesh.findPath:' + encodePosition(startPos) + ':' + encodePosition(endPos));
		if (!options) options = {};

		const startTime = Game.cpu.getUsed();
		const startRoom = startPos.roomName;
		const endRoom = endPos.roomName;
		const openList: NavMeshPathfindingEntry[] = [];
		const openListLookup: Record<string, boolean> = {};
		const closedList: Record<string, boolean> = {};
		if (!this.memory.rooms[startRoom]) {
			// Generate a provisional nav mesh entry so future calls can route through this room.
			this.generateForRoom(startRoom);
		}

		if (!this.memory.rooms[startRoom]) {
			// Still no entry after generation attempt — cannot find a path.
			return {
				incomplete: true,
			};
		}

		const roomMemory = this.memory.rooms[startRoom];
		this.addExitsToOpenList(this.getAvailableExits(startPos, startRoom), openList, openListLookup, startRoom, endRoom);
		this.addPortalsToOpenList(openList, openListLookup, startRoom, endRoom);

		while (openList.length > 0) {
			if (Game.cpu.getUsed() - startTime > (options.maxCpu || 5)) {
				// Used too much CPU for finding a path. abort.
				return {
					incomplete: true,
				};
			}

			const current = this.popBestCandidate(openList);
			const nextRoom = current.portal ? current.targetRoom : this.getAdjacentRoom(current.roomName, current.exitId);
			const correspondingExit = current.portal ? null : this.getCorrespondingExitId(current.exitId);
			closedList[`${current.roomName}/${current.pos}`] = true;

			if (nextRoom === endRoom) {
				// @todo There might be shorter paths to the actual endPosition.
				// @todo Check if we came out in the correct region.

				// Alright, we arrived! Get final path.
				return {
					path: [...this.pluckRoomPath(current), endPos],
					length: current.totalSteps,
					incomplete: false,
				};
			}

			if (options.maxPathLength && current.pathLength >= options.maxPathLength) {
				continue;
			}

			if (!this.memory.rooms[nextRoom]) {
				// Generate a provisional nav mesh entry so we can route through this room.
				this.generateForRoom(nextRoom);
			}

			const roomMemory = this.memory.rooms[nextRoom];
			if (!roomMemory) {
				// Still no entry after generation attempt — treat room as impassable.
				continue;
			}

			if (current.portal) {
				const portalBack = _.find(roomMemory.portals, p => p.room === current.roomName);
				const exitPos = portalBack ? portalBack.pos : (25 + (50 * 25));
				if (closedList[`${nextRoom}/${exitPos}`]) continue;

				closedList[`${nextRoom}/${exitPos}`] = true;
			}
			else if (roomMemory.exits[correspondingExit]) {
				const exitPos = roomMemory.exits[correspondingExit].center;
				if (closedList[`${nextRoom}/${exitPos}`]) continue;

				closedList[`${nextRoom}/${exitPos}`] = true;
			}

			if (hivemind.segmentMemory.isReady()) {
				const roomIntel = getRoomIntel(nextRoom);
				if (roomIntel.isOwned()) {
					if (!options.allowDanger && !hivemind.relations.isAlly(roomIntel.getOwner())) continue;
				}
			}
	
			const costMultiplier = this.calculateCostMultiplier(nextRoom, options.allowDanger);
			for (const exit of this.getAvailableExitsCorrespondingTo(nextRoom, correspondingExit, current.portal)) {
				// Check if in closed list.
				if (closedList[`${nextRoom}/${exit.center}`]) continue;
				if (openListLookup[`${nextRoom}/${exit.center}`]) continue;

				if (!current.portal) {
					// If there's a weird path mismatch, skip.
					const noPath1 = !roomMemory.paths[exit.id] || !roomMemory.paths[exit.id][correspondingExit];
					const noPath2 = !roomMemory.paths[correspondingExit] || !roomMemory.paths[correspondingExit][exit.id];
					if (noPath1 && noPath2) continue;
				}

				const segmentLength = current.portal ? 25 : (roomMemory.paths[exit.id] && roomMemory.paths[exit.id][correspondingExit]) || roomMemory.paths[correspondingExit][exit.id];
				const item = {
					exitId: exit.id,
					pos: exit.center,
					roomName: nextRoom,
					parent: current,
					pathLength: current.pathLength + (costMultiplier * segmentLength),
					totalSteps: current.totalSteps + segmentLength,
					heuristic: (Game.map.getRoomLinearDistance(nextRoom, endRoom) - 1) * 50,
					portal: false,
				};

				if (nextRoom === endRoom) {
					item.pos = serializeCoords(endPos.x, endPos.y);
					item.heuristic = 0;
					item.pathLength = current.pathLength + (costMultiplier * (current.portal ? 25 : roomMemory.paths[correspondingExit][0]));
					item.totalSteps = current.totalSteps + (current.portal ? 25 : roomMemory.paths[correspondingExit][0]);
				}

				openList.push(item);
				openListLookup[`${nextRoom}/${exit.center}`] = true;
				openListLookup[`${nextRoom}/${item.pos}`] = true;
			}

			for (const portal of roomMemory.portals || []) {
				// Check if in closed list.
				if (closedList[`${nextRoom}/${portal.pos}`]) continue;
				if (openListLookup[`${nextRoom}/${portal.pos}`]) continue;

				const item = {
					exitId: null,
					pos: portal.pos,
					roomName: nextRoom,
					parent: current,
					pathLength: current.pathLength + (costMultiplier * 25),
					totalSteps: current.totalSteps + 25,
					heuristic: (Game.map.getRoomLinearDistance(nextRoom, endRoom) - 1) * 50,
					portal: true,
					targetRoom: portal.room,
				};

				if (nextRoom === endRoom) {
					item.pos = serializeCoords(endPos.x, endPos.y);
					item.heuristic = 0;
				}

				openList.push(item);
				openListLookup[`${nextRoom}/${item.pos}`] = true;
			}
		}

		// No solution using nav mesh. Try normal pathfinding?
		// @todo Include path that gets us closest?
		return {
			incomplete: true,
		};
	}

	getAvailableExits(startPos: RoomPosition, roomName: string): Array<{
		id: number;
		center: number;
	}> {
		const roomMemory = this.memory.rooms[roomName];
		if (!roomMemory.regions) return roomMemory.exits;

		const costMatrix = getCostMatrix(roomName, {ignoreMilitary: true});
		for (const region of roomMemory.regions) {
			// Check if we can reach region center.
			const result = PathFinder.search(
				startPos,
				deserializePosition(region.center, roomName),
				{
					roomCallback: () => costMatrix,
					maxRooms: 1,
				},
			);

			if (result.incomplete) continue;

			// Exits for this region are available.
			return _.filter(roomMemory.exits, exit => region.exits.includes(exit.id));
		}

		return [];
	}

	getAvailableExitsCorrespondingTo(roomName: string, exitId: number | null, isPortal: boolean): Array<{
		id: number;
		center: number;
	}> {
		const roomMemory = this.memory.rooms[roomName];
		if (isPortal) return roomMemory.exits;

		if (!roomMemory.regions) return _.filter(roomMemory.exits, exit => exit.id !== exitId);

		// Find region containing corresponding exit.
		const region = _.find(roomMemory.regions, (region: any) => region.exits.includes(exitId));
		if (!region) return [];

		return _.filter(roomMemory.exits, exit => exit.id !== exitId && region.exits.includes(exit.id));
	}

	addExitsToOpenList(exits: Array<{id: number; center: number;}>, openList: NavMeshPathfindingEntry[], openListLookup: Record<string, boolean>, roomName: string, endRoom: string) {
		const roomMemory = this.memory.rooms[roomName];
		for (const exit of exits) {
			const segmentLength = roomMemory.paths[exit.id] ? roomMemory.paths[exit.id][0] : 50;
			const entry: NavMeshPathfindingEntry = {
				exitId: exit.id,
				pos: exit.center,
				roomName,
				parent: null,
				pathLength: segmentLength,
				totalSteps: segmentLength,
				heuristic: (Game.map.getRoomLinearDistance(roomName, endRoom) - 1) * 50,
				portal: false,
			};
			openList.push(entry);
			openListLookup[`${roomName}/${entry.pos}`] = true;
		}
	}

	addPortalsToOpenList(openList: NavMeshPathfindingEntry[], openListLookup: Record<string, boolean>, roomName: string, endRoom: string) {
		const roomMemory = this.memory.rooms[roomName];
		for (const portal of roomMemory.portals || []) {
			const entry: NavMeshPathfindingEntry = {
				exitId: null,
				pos: portal.pos,
				roomName,
				parent: null,
				pathLength: 25,
				totalSteps: 25,
				heuristic: (Game.map.getRoomLinearDistance(roomName, endRoom) - 1) * 50,
				portal: true,
				targetRoom: portal.room,
			};
			openList.push(entry);
			openListLookup[`${roomName}/${entry.pos}`] = true;
		}
	}

	calculateCostMultiplier(roomName: string, allowDanger: boolean): number {
		let costMultiplier = 1;
		if (hivemind.segmentMemory.isReady()) {
			const roomIntel = getRoomIntel(roomName);
			if (roomIntel.isOwned()) {
				if (!hivemind.relations.isAlly(roomIntel.getOwner())) {
					costMultiplier *= 5;
				}
			}
			else if (roomIntel.isClaimed() && roomIntel.getReservationStatus().username !== 'Invader') {
				costMultiplier *= 1.5;
			}
			else if (_.size(roomIntel.getStructures(STRUCTURE_KEEPER_LAIR)) > 0) {
				// Allow pathing through source keeper rooms since we can safely avoid them.
				costMultiplier *= 1.2;
			}
		}

		if (Memory.rooms[roomName]?.enemies && !Memory.rooms[roomName]?.enemies?.safe && !allowDanger) {
			// Avoid rooms with enemies in them if possible.
			costMultiplier *= 2;
		}

		return costMultiplier;
	}

	popBestCandidate(openList: NavMeshPathfindingEntry[]): NavMeshPathfindingEntry {
		// Find element id with lowest pathLength + heuristic.
		let minId = null;
		let minDist = 0;
		for (const [i, element] of openList.entries()) {
			if (minId === null || minDist > (element.pathLength + element.heuristic)) {
				minId = i;
				minDist = element.pathLength + element.heuristic;
			}
		}

		if (minId < openList.length - 1) {
			// Swap min element to end of array.
			const temporary = openList[openList.length - 1];
			openList[openList.length - 1] = openList[minId];
			openList[minId] = temporary;
		}

		return openList.pop();
	}

	getAdjacentRoom(roomName: string, exitId: number): string {
		// @todo Use RoomIntel.getExits() or Game.map.describeExits() instead.
		const parts = /(\w)(\d+)(\w)(\d+)/.exec(roomName);

		const dir = Math.floor(exitId / 20);
		switch (dir) {
			case 0:
				// Exit is due north.
				if (parts[3] === 'N') {
					return parts[1] + parts[2] + parts[3] + (Number.parseInt(parts[4], 10) + 1);
				}

				if (parts[4] === '0') {
					return parts[1] + parts[2] + 'N0';
				}

				return parts[1] + parts[2] + parts[3] + (Number.parseInt(parts[4], 10) - 1);

			case 1:
				// Exit is due east.
				if (parts[1] === 'E') {
					return parts[1] + (Number.parseInt(parts[2], 10) + 1) + parts[3] + parts[4];
				}

				if (parts[2] === '0') {
					return 'E0' + parts[3] + parts[4];
				}

				return parts[1] + (Number.parseInt(parts[2], 10) - 1) + parts[3] + parts[4];

			case 2:
				// Exit is due south.
				if (parts[3] === 'S') {
					return parts[1] + parts[2] + parts[3] + (Number.parseInt(parts[4], 10) + 1);
				}

				if (parts[4] === '0') {
					return parts[1] + parts[2] + 'S0';
				}

				return parts[1] + parts[2] + parts[3] + (Number.parseInt(parts[4], 10) - 1);

			default:
				// Exit is due west.
				if (parts[1] === 'W') {
					return parts[1] + (Number.parseInt(parts[2], 10) + 1) + parts[3] + parts[4];
				}

				if (parts[2] === '0') {
					return 'W0' + parts[3] + parts[4];
				}

				return parts[1] + (Number.parseInt(parts[2], 10) - 1) + parts[3] + parts[4];
		}
	}

	getCorrespondingExitId(exitId: number): number {
		return (exitId + 40) % 80;
	}

	pluckRoomPath(current: NavMeshPathfindingEntry): RoomPosition[] {
		const path = [deserializePosition(current.pos, current.roomName)];
		while (current.parent) {
			current = current.parent;
			path.push(deserializePosition(current.pos, current.roomName));
		}

		return path.reverse();
	}

	cleanMemory() {
		for (const roomName in this.memory.rooms) {
			if (Game.time - this.memory.rooms[roomName].gen < CREEP_LIFE_TIME * 50) continue;

			delete this.memory.rooms[roomName];
		}
	}

	getRoomDistance(room1: string, room2: string): number {
		const route = cache.inHeap('roomDistanceRoute:' + room1 + '.' + room2, 1000, () => {
			return this.findPath(new RoomPosition(25, 25, room1), new RoomPosition(25, 25, room2), {maxPathLength: 700});
		});
		const roomLinearDistance = Game.map.getRoomLinearDistance(room1, room2);
		if (route.incomplete) return roomLinearDistance;

		return Math.max(route.path.length - 1, roomLinearDistance);
	}

	/**
	 * Returns all rooms reachable from a given start room within a maximum
	 * number of room hops, along with each room's hop distance.
	 *
	 * @param {string} startRoom
	 *   Name of the room to start from.
	 * @param {number} maxRoomDistance
	 *   Maximum number of room hops to explore.
	 * @return {Map<string, number>}
	 *   Map of reachable room names to their hop distances from startRoom.
	 */
	getReachableRooms(startRoom: string, maxRoomDistance: number, allowDanger: boolean = false): Map<string, number> {
		mark('navMesh.getReachableRooms:' + startRoom + ':' + maxRoomDistance);
		return cache.inHeap('reachableRooms:' + startRoom + ':' + maxRoomDistance + ':' + (allowDanger ? '1' : '0'), 500, () => {
			const reachable = new Map<string, number>();
			reachable.set(startRoom, 0);

			const queue: Array<{roomName: string; distance: number}> = [{roomName: startRoom, distance: 0}];

			while (queue.length > 0) {
				const current = queue.shift();
				if (current.distance >= maxRoomDistance) continue;

				if (!this.memory.rooms[current.roomName]) {
					this.generateForRoom(current.roomName);
				}

				const roomMemory = this.memory.rooms[current.roomName];
				if (!roomMemory) continue;

				for (const exit of roomMemory.exits) {
					const nextRoom = this.getAdjacentRoom(current.roomName, exit.id);
					if (reachable.has(nextRoom)) continue;

					if (hivemind.segmentMemory.isReady()) {
						const roomIntel = getRoomIntel(nextRoom);
						if (roomIntel.isOwned()) {
							if (!allowDanger && !hivemind.relations.isAlly(roomIntel.getOwner())) continue;
						}
					}

					reachable.set(nextRoom, current.distance + 1);
					queue.push({roomName: nextRoom, distance: current.distance + 1});
				}

				for (const portal of roomMemory.portals || []) {
					if (reachable.has(portal.room)) continue;

					reachable.set(portal.room, current.distance + 1);
					queue.push({roomName: portal.room, distance: current.distance + 1});
				}
			}

			return reachable;
		});
	}
}
