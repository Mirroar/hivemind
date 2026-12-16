import RoomManager from './room-manager';

/**
 * Creates the room manager of an owned room.
 *
 * Plugins can override the `RoomManagerFactory` service with a subclass that
 * returns a subclass of `RoomManager`.
 */
export default class RoomManagerFactory {
	create(room: Room): RoomManager {
		return new RoomManager(room);
	}
}
