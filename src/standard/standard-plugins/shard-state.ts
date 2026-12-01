import interShard from '../intershard';

let cachedTime: number;
let cachedHasRooms = false;
let cachedHasEstablishedRooms = false;

function update() {
	if (cachedTime === Game.time) return;

	const interShardMemory = interShard.getLocalMemory();
	cachedHasRooms = Boolean(interShardMemory.info && interShardMemory.info.ownedRooms > 0);
	cachedHasEstablishedRooms = cachedHasRooms && interShardMemory.info.maxRoomLevel > 3;
	cachedTime = Game.time;
}

/**
 * Checks if we own any rooms on this shard.
 *
 * The result is determined once per tick, the first time it is requested.
 *
 * @return {boolean}
 *   True if at least one room is owned.
 */
export function shardHasRooms(): boolean {
	update();
	return cachedHasRooms;
}

/**
 * Checks if we own rooms on this shard that are beyond the earliest levels.
 *
 * The result is determined once per tick, the first time it is requested.
 *
 * @return {boolean}
 *   True if at least one room is above level 3.
 */
export function shardHasEstablishedRooms(): boolean {
	update();
	return cachedHasEstablishedRooms;
}
