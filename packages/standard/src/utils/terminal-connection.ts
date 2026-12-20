import cache from '@hivemind-bot/core/utils/cache';
import hivemind from '@hivemind-bot/core/hivemind';

/**
 * Checks whether terminals in two rooms of the current shard can trade with
 * each other.
 *
 * Transfers and market deals between rooms are limited by chains of active
 * terminal nodes, so trades between unconnected rooms are impossible and must
 * not be attempted.
 *
 * Connection status changes rarely and trades with rooms that lost their
 * connection in the meantime simply fail with an error, so results are cached
 * for `terminalConnectionCacheDuration` ticks.
 *
 * @param {string} roomName1
 *   Name of the first room.
 * @param {string} roomName2
 *   Name of the second room.
 *
 * @return {boolean}
 *   True if resources can supposedly be transferred between the two rooms.
 */
function hasTerminalConnection(roomName1: string, roomName2: string): boolean {
	if (!roomName1 || !roomName2) return false;

	// A room is always connected to itself.
	if (roomName1 === roomName2) return true;

	// Connectivity is symmetric, use a stable cache key for both directions.
	const cacheKey = roomName1 < roomName2
		? 'terminalConnection:' + roomName1 + ':' + roomName2
		: 'terminalConnection:' + roomName2 + ':' + roomName1;

	// Fall back to caching for the current tick only if no duration is set.
	const cacheDuration = hivemind.settings.get('terminalConnectionCacheDuration') ?? 0;

	const connected: boolean = cache.inHeap<boolean>(cacheKey, cacheDuration, () => Boolean(Game.map.hasTerminalConnection(roomName1, roomName2)));

	return connected;
}

export {
	hasTerminalConnection,
};
