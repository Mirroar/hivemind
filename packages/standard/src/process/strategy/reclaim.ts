import container from '@hivemind-bot/core/utils/container';
import Process from '@hivemind-bot/core/process/process';
import hivemind from '@hivemind-bot/core/hivemind';
import ReclaimManager from '../../reclaim-manager';

export default class ReclaimProcess extends Process {
	manager: ReclaimManager;

	constructor(parameters: ProcessParameters) {
		super(parameters);
		this.manager = container.get('ReclaimManager');
	}

	/**
	 * Sends builders to destroyed rooms we still have control over.
	 */
	run() {
		this.markReclaimableRooms();
		this.manager.cleanReclaimMemory();
	}

	/**
	 * Keeps a record of reclaimable rooms.
	 */
	markReclaimableRooms() {
		for (const room of Game.myRooms) {
			this.manager.updateReclaimStatus(room);
		}
	}
}
