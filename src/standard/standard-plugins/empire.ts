import {shardHasEstablishedRooms} from './shard-state';
import hivemind, {PROCESS_PRIORITY_LOW} from '@hivemind-bot/core/hivemind';
import {definePlugin} from '@hivemind-bot/core/plugin/types';
import ManagePowerCreepsProcess from '../process/power-creeps/manage';
import ReportProcess from '../process/report';
import ResourcesProcess from '../process/resources';
import SpawnPowerCreepsProcess from '../process/power-creeps/spawn';
import TradeProcess from '../process/trade';

/**
 * Empire-wide management: trade, resource balancing, reports, power creeps.
 */
export const standardEmpire = definePlugin({
	name: 'standard.empire',
	dependsOn: ['standard.base'],
	processes: [
		{
			id: 'empire.trade',
			process: TradeProcess,
			phase: 'empire',
			when: shardHasEstablishedRooms,
			interval: 20,
			priority: PROCESS_PRIORITY_LOW,
		},
		{
			id: 'empire.resources',
			process: ResourcesProcess,
			phase: 'empire',
			when: shardHasEstablishedRooms,
			interval: 5,
		},
		{
			id: 'empire.report',
			process: ReportProcess,
			phase: 'empire',
			interval: 100,
		},
		{
			id: 'empire.power_creeps.manage',
			process: ManagePowerCreepsProcess,
			phase: 'empire',
			interval: () => hivemind.settings.get('powerCreepUpgradeCheckInterval'),
		},
		{
			id: 'empire.power_creeps.spawn',
			process: SpawnPowerCreepsProcess,
			phase: 'empire',
			interval: 100,
		},
	],
});
