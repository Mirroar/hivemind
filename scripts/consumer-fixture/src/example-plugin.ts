import {definePlugin} from '@hivemind-bot/core';
import Process from '@hivemind-bot/core/process/process';
import RoomPolicy from '@hivemind-bot/standard/policy/room-policy';

// Declared in a plugin, merged into the settings of core and standard.
declare global {
	interface SettingsObject {
		consumerFixtureSetting: boolean;
	}
}

class FixtureRoomPolicy extends RoomPolicy {
	isReserved(roomName: string): boolean {
		return roomName === 'W0N0' || super.isReserved(roomName);
	}
}

class FixtureProcess extends Process {
	run() {
		console.log('consumer fixture process ran');
	}
}

export default definePlugin({
	name: 'consumer-fixture',
	settings: {consumerFixtureSetting: true},
	services(container) {
		container.set('RoomPolicy', () => new FixtureRoomPolicy());
	},
	processes: [
		{id: 'consumer-fixture.process', process: FixtureProcess, phase: 'empire', interval: 10},
	],
	hooks: {
		onGlobalReset() {
			console.log('consumer fixture reset');
		},
	},
});
