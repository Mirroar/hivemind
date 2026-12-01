/* global RoomPosition */

import cache from '@hivemind-bot/core/utils/cache';
import container from '@hivemind-bot/core/utils/container';
import hivemind from '@hivemind-bot/core/hivemind';
import Process from '@hivemind-bot/core/process/process';
import RemotePathManager from '../empire/remote-path-manager';
import RoomStatus from '../room/room-status';
import {deserializePosition, encodePosition} from '../utils/serialization';
import {getRoomIntel} from '../room-intel';

// @todo Move constants to settings.
const drawIntelStatus = false;
const drawMiningStatus = true;

/**
 * Displays map visuals.
 */
export default class MapVisualsProcess extends Process {
	roomStatus: RoomStatus;

	constructor(parameters: ProcessParameters) {
		super(parameters);

		this.roomStatus = container.get('RoomStatus');
	}

	/**
	 * Creates map visuals for our empire.
	 */
	run() {
		if (hivemind.settings.get('disableMapVisuals') || !Game.map.visual) return;

		let drawn = false;
		const visuals = cache.inHeap('map-visuals', 10, () => {
			this.drawExpansionStatus();

			// We need to check a combination of entries in room memory, and those
			// contained in RoomStatus.
			for (const roomName of this.roomStatus.getAllKnownRooms()) {
				if (typeof roomName !== 'string') continue;

				this.drawIntelStatus(roomName);
				this.drawRoomStatus(roomName);
				this.drawRemoteMinePaths(roomName);
			}

			// @todo Make sure we actually need this loop.
			for (const roomName in _.filter(Memory.rooms, (mem, roomName) => !this.roomStatus.hasRoom(roomName))) {
				if (typeof roomName !== 'string') continue;

				this.drawIntelStatus(roomName);
			}

			this.drawNavMesh();

			drawn = true;
			return Game.map.visual.export();
		});

		if (!drawn) Game.map.visual.import(visuals);
	}

	/**
	 * Marks how current our intel on a given room is.
	 *
	 * @param {string} roomName
	 *   Name of the room in question.
	 */
	drawIntelStatus(roomName: string) {
		if (!drawIntelStatus) return;
		if (!hivemind.segmentMemory.isReady()) return;

		const intel = getRoomIntel(roomName);
		const age = intel.getAge();
		const color = age < 200 ? '#00ff00' : (age < 2000 ? '#ffff00' : age < 10_000 ? '#ff8888' : '#888888');

		Game.map.visual.text('•', new RoomPosition(3, 3, roomName), {color, fontSize: 10});
	}

	/**
	 * Visualizes expansion score for each room.
	 *
	 * @param {string} roomName
	 *   Name of the room in question.
	 */
	drawRoomStatus(roomName: string) {
		const scoutPriority = this.roomStatus.getScoutPriority(roomName);
		if (drawIntelStatus && scoutPriority > 0) {
			Game.map.visual.text(scoutPriority.toPrecision(2), new RoomPosition(3, 23, roomName), {fontSize: 5});
			Game.map.visual.line(new RoomPosition(25, 25, roomName), new RoomPosition(25, 25, this.roomStatus.getOrigin(roomName)), {opacity: 0.5, width: 1});
		}

		const expansionScore = this.roomStatus.getExpansionScore(roomName);
		if (!expansionScore) return;
		if (expansionScore < this.getExpansionScoreCutoff()) return;

		Game.map.visual.text(expansionScore.toPrecision(3), new RoomPosition(8, 4, roomName), {fontSize: 7, align: 'left', color: '#80ff80'});
	}

	getExpansionScoreCutoff(): number {
		return cache.inHeap('expansionScoreCutoff', 5000, () => _.max(_.map(this.roomStatus.getPotentialExpansionTargets(), (roomName: string) => {
			if (Game.rooms[roomName]?.isMine()) return 0;

			return this.roomStatus.getExpansionScore(roomName);
		})) - 0.5);
	}

	drawExpansionStatus() {
		if (!Memory.strategy.expand) return;

		// Visualize failed expansion attempts.
		for (const attempt of Memory.strategy.expand.failedExpansions || []) {
			Game.map.visual.circle(new RoomPosition(25, 25, attempt.roomName), {fill: '#ff0000', opacity: 0.2, radius: 25});
			Game.map.visual.circle(new RoomPosition(25, 25, attempt.roomName), {fill: '#ff0000', opacity: 0.2, radius: 125});
		}

		// Visualize current expansion target.
		if (Memory.strategy.expand.currentTarget) {
			const targetMemory = Memory.strategy.expand.currentTarget;
			const targetPosition = new RoomPosition(10, 10, targetMemory.roomName);

			for (const roomName of targetMemory.supportingRooms || []) {
				Game.map.visual.line(new RoomPosition(25, 25, roomName), targetPosition, {opacity: 0.35, lineStyle: 'dashed'});
			}

			Game.map.visual.line(new RoomPosition(25, 25, targetMemory.spawnRoom), targetPosition, {opacity: 0.5});
			Game.map.visual.text('🏴', targetPosition);
		}
	}

	drawRemoteMinePaths(roomName: string) {
		if (!hivemind.segmentMemory.isReady()) return;

		const sourceAssignments = Memory.strategy?.remoteHarvesting?.sourceAssignments ?? {};

		const remotePathManager = new RemotePathManager();
		const intel = getRoomIntel(roomName);
		for (const coords of intel.getSourcePositions()) {
			const position = new RoomPosition(coords.x, coords.y, roomName);
			const encoded = encodePosition(position);

			const assignedRoom = sourceAssignments[encoded];
			const isActive = Boolean(assignedRoom);

			const path = isActive
				? remotePathManager.getPathTo(position, assignedRoom)
				: remotePathManager.getPathFor(position);

			if (!path) {
				Game.map.visual.text('🚫', position, {color: '#ff0000', fontSize: 5});
				continue;
			}

			if (isActive && drawMiningStatus) {
				Game.map.visual.text('⛏', position, {fontSize: 5});
			}

			const pathLength = path.length;
			Game.map.visual.text(pathLength.toString(), position, {fontSize: 4, align: 'left'});

			Game.map.visual.poly(this.getPathSegments(path), {
				opacity: isActive ? 0.5 : 0.2,
				stroke: isActive ? '#00ffff' : '#aaaaaa',
			});
		}
	}

	getPathSegments(path: RoomPosition[]): RoomPosition[] {
		const segments: RoomPosition[] = [];
		for (let i = path.length - 1; i > 0; i -= 5) {
			segments.push(path[i]);
		}
		segments.push(path[0]);

		return segments;
	}

	/**
	 * Visualizes nav mesh data.
	 */
	drawNavMesh() {
		if (!hivemind.settings.get('visualizeNavMesh')) return;
		if (!Memory.nav) return;
		_.each(Memory.nav.rooms, (navInfo, roomName) => {
			// Provisional entries (generated without vision) are shown in a distinct
			// style so it's clear they are best-guess data only.
			let color = '#ffffff';
			let opacity = 1;
			let lineStyle: 'dotted' | 'dashed' | 'solid' = 'dotted';

			if (navInfo.provisional) {
				color = '#4080c0';
				opacity = 0.6;
				lineStyle = 'dashed';
			}
			else if (hivemind.segmentMemory.isReady()) {
				const roomIntel = getRoomIntel(roomName);
				if (roomIntel.isOwned()) {
					color = '#ff0000';
				}
				else if (roomIntel.isClaimed()) {
					color = '#ffff00';
				}
				else if (_.size(roomIntel.getStructures(STRUCTURE_KEEPER_LAIR)) > 0) {
					color = '#ff8000';
				}
			}

			const style = {
				color,
				opacity,
				width: 2,
				lineStyle,
			};

			for (const portal of navInfo.portals || []) {
				Game.map.visual.line(new RoomPosition(25, 25, portal.room), new RoomPosition(25, 25, roomName), {...style, color: '#8080ff', width: 1});
			}

			if (!navInfo.regions) {
				// Single region, all exits are connected.
				for (const exit of navInfo.exits) {
					Game.map.visual.line(new RoomPosition(25, 25, roomName), deserializePosition(exit.center, roomName), style);
				}

				return;
			}

			// Multiple regions, all exits are connected.
			for (const region of navInfo.regions) {
				for (const exit of navInfo.exits) {
					if (!region.exits.includes(exit.id)) continue;

					Game.map.visual.line(deserializePosition(region.center, roomName), deserializePosition(exit.center, roomName), style);
				}
			}
		});
	}
}
