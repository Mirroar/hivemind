import {shardHasEstablishedRooms, shardHasRooms} from './shard-state';
import hivemind, {PROCESS_PRIORITY_HIGH, PROCESS_PRIORITY_LOW} from '@hivemind-bot/core/hivemind';
import {definePlugin} from '@hivemind-bot/core/plugin/types';
import CleanupProcess from '../process/cleanup';
import DepositMiningProcess from '../process/strategy/deposits';
import ExpandProcess from '../process/strategy/expand';
import InterShardProcess from '../process/strategy/intershard';
import PlayerIntelProcess from '../process/player-intel';
import PowerMiningProcess from '../process/strategy/power';
import ReclaimProcess from '../process/strategy/reclaim';
import RemoteMiningProcess from '../process/strategy/mining';

/**
 * Shard-level strategy: expansion, remote mining, power and deposit mining.
 */
export const standardStrategy = definePlugin({
	name: 'standard.strategy',
	dependsOn: ['standard.base'],
	processes: [
		{
			// @todo This process could be split up - decisions about when and where to expand can be executed at low priority. But management of actual expansions is high priority.
			id: 'strategy.expand',
			process: ExpandProcess,
			phase: 'strategy',
			when: shardHasEstablishedRooms,
			interval: () => Memory.hivemind.canExpand ? 5 : 50,
			priority: PROCESS_PRIORITY_HIGH,
		},
		{
			id: 'strategy.remote_mining',
			process: RemoteMiningProcess,
			phase: 'strategy',
			when: shardHasRooms,
			interval: () => _.size(Game.myRooms) === 1 ? 20 : 100,
		},
		{
			id: 'player-intel',
			process: PlayerIntelProcess,
			phase: 'strategy',
			when: shardHasRooms,
			interval: 100,
			requireSegments: true,
		},
		{
			id: 'cleanup',
			process: CleanupProcess,
			phase: 'strategy',
			when: shardHasRooms,
			interval: 100,
			priority: PROCESS_PRIORITY_LOW,
			requireSegments: true,
		},
		{
			id: 'strategy.power_mining',
			process: PowerMiningProcess,
			phase: 'strategy',
			when: shardHasEstablishedRooms,
			interval: () => hivemind.settings.get('powerMiningCheckInterval'),
		},
		{
			id: 'strategy.deposit_mining',
			process: DepositMiningProcess,
			phase: 'strategy',
			when: shardHasEstablishedRooms,
			interval: 100,
		},
		{
			id: 'strategy.reclaim',
			process: ReclaimProcess,
			phase: 'strategy',
			when: shardHasEstablishedRooms,
			interval: 100,
			priority: PROCESS_PRIORITY_LOW,
		},
		{
			id: 'strategy.inter_shard',
			process: InterShardProcess,
			phase: 'strategy',
			interval: 100,
			priority: PROCESS_PRIORITY_LOW,
		},
	],
});
