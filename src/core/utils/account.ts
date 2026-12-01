
let ownUserName: string;

/**
 * Dynamically determines the username of the current user.
 *
 * @return {string}
 *   The determined user name.
 */
function getUsername(): string {
	if (ownUserName) return ownUserName;

	if (_.size(Game.spawns) === 0) {
		if (_.size(Game.creeps) === 0) {
			const ownedRooms = _.filter(Game.rooms, room => room.controller?.my);
			if (ownedRooms.length === 0) return '@undefined';

			ownUserName = _.sample(ownedRooms).controller.owner.username;
			return ownUserName;
		}

		ownUserName = _.sample(Game.creeps).owner.username;
		return ownUserName;
	}

	ownUserName = _.sample(Game.spawns).owner.username;
	return ownUserName;
}

export {
	getUsername,
};
