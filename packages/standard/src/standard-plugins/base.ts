import {runCleanup, showDebug} from './cleanup';
import hivemind, {PROCESS_PRIORITY_ALWAYS, PROCESS_PRIORITY_LOW} from '@hivemind-bot/core/hivemind';
import {definePlugin} from '@hivemind-bot/core/plugin/types';
import balancer from '../excess-energy-balancer';
import {clearHeapMemory} from '../prototype/creep';
import brawlerRole from '../role/brawler';
import builderRole from '../role/builder';
import squadBrawlerRole from '../role/squad-brawler';
import claimerRole from '../role/claimer';
import CombatManager from '../creep/combat-manager';
import CreepManager from '../creep-manager';
import depositHarvesterRole from '../role/harvester.deposit';
import dismantlerRole from '../role/dismantler';
import guardianRole from '../role/guardian';
import harvesterRole from '../role/harvester';
import HelpReport from '../report/help';
import helperRole from '../role/helper';
import mineBuilderRole from '../role/builder.mines';
import muleRole from '../role/mule';
import powerHarvesterRole from '../role/power/harvester';
import powerHaulerRole from '../role/power/hauler';
import relayHaulerRole from '../role/hauler.relay';
import remoteBuilderRole from '../role/builder.remote';
import remoteHarvesterRole from '../role/harvester.remote';
import scoutRole from '../role/scout';
import skKillerRole from '../role/sk-killer';
import squadCivilianRole from '../role/squad-civilian';
import transporterRole from '../role/transporter';
import unassignedRole from '../role/unassigned';
import upgraderRole from '../role/upgrader';
import FunnelManager from '../empire/funnel-manager';
import LabManager from '../empire/lab-manager';
import NavMesh from '../utils/nav-mesh';
import PlayerIntelManager from '../player-intel-manager';
import ProcessReport from '../report/process';
import ReclaimManager from '../reclaim-manager';
import RemoteMinePrioritizer from '../empire/remote-mine-prioritizer';
import RemotePathManager from '../empire/remote-path-manager';
import ReportManager from '../report/report-manager';
import ResourceInformation from '../utils/resource-information';
import defaultSettings from '../settings.default';
import gatherCpuStats from '../report/cpu-stats';
import type Role from '../role/role';
import type SpawnRole from '../spawn-role/spawn-role';
import ResourceLevelManager from '../room/resource-level-manager';
import ResourcesReport from '../report/resources';
import RolesReport from '../report/roles';
import RoomManagerFactory from '../room/room-manager-factory';
import RoomPolicy from '../policy/room-policy';
import RoomSignGenerator from '../room/sign-generator';
import RoomSignManager from '../room/sign-manager';
import RoomsReport from '../report/rooms';
import RoomStatus from '../room/room-status';
import ShardPolicy from '../policy/shard-policy';
import SpawnManager from '../spawn-manager';
import Squad from '../squad';
import SquadManager from '../manager.squad';
import TradeRouteManager from '../empire/trade-route-manager';
import TrafficManager from '../creep/traffic-manager';
import brawlerSpawnRole from '../spawn-role/brawler';
import builderSpawnRole from '../spawn-role/builder';
import remoteMineDefenseSpawnRole from '../spawn-role/remote-mine-defense';
import depositHarvesterSpawnRole from '../spawn-role/harvester.deposit';
import dismantlerSpawnRole from '../spawn-role/dismantler';
import harvesterSpawnRole from '../spawn-role/harvester';
import helperSpawnRole from '../spawn-role/helper';
import mineralHarvesterSpawnRole from '../spawn-role/harvester.minerals';
import muleSpawnRole from '../spawn-role/mule';
import powerHarvesterSpawnRole from '../spawn-role/harvester.power';
import powerHaulerSpawnRole from '../spawn-role/hauler.power';
import reclaimSpawnRole from '../spawn-role/reclaim';
import remoteMiningSpawnRole from '../spawn-role/remote-mining';
import roomDefenseSpawnRole from '../spawn-role/room-defense';
import scoutSpawnRole from '../spawn-role/scout';
import squadSpawnRole from '../spawn-role/squad';
import squadCivilianSpawnRole from '../spawn-role/squad-civilian';
import transporterSpawnRole from '../spawn-role/transporter';
import upgraderSpawnRole from '../spawn-role/upgrader';

import AlliesProcess from '../process/allies';
import CreepsProcess from '../process/creeps';
import HeapVisualsProcess from '../process/heap-visuals';
import InitProcess from '../process/init';
import MapVisualsProcess from '../process/map-visuals';
import RoomsProcess from '../process/rooms';
import ScoutProcess from '../process/strategy/scout';

declare global {
	interface DependencyInjectionContainer {
		CombatManager: CombatManager;
		CreepManager: CreepManager;
		HelpReport: HelpReport;
		FunnelManager: FunnelManager;
		LabManager: LabManager;
		NavMesh: NavMesh;
		PlayerIntelManager: PlayerIntelManager;
		ProcessReport: ProcessReport;
		ReclaimManager: ReclaimManager;
		RemoteMinePrioritizer: RemoteMinePrioritizer;
		RemotePathManager: RemotePathManager;
		ReportManager: ReportManager;
		ResourceInformation: ResourceInformation;
		ResourceLevelManager: ResourceLevelManager;
		ResourcesReport: ResourcesReport;
		RolesReport: RolesReport;
		RoomManagerFactory: RoomManagerFactory;
		RoomPolicy: RoomPolicy;
		RoomSignGenerator: RoomSignGenerator;
		RoomSignManager: RoomSignManager;
		RoomsReport: RoomsReport;
		RoomStatus: RoomStatus;
		ShardPolicy: ShardPolicy;
		SpawnManager: SpawnManager;
		SquadManager: SquadManager;
		TradeRouteManager: TradeRouteManager;
		TrafficManager: TrafficManager;
	}
}

/**
 * Core of the standard bot: managers, creep roles, spawn roles and the
 * processes that always run.
 */
export const standardBase = definePlugin({
	name: 'standard.base',
	settings: defaultSettings,
	services(container) {
		container.set('creepRoleRegistry', c => ({
			register: (name, role) => {
				c.get('CreepManager').registerCreepRole(name, role as Role);
			},
		}));
		container.set('spawnRoleRegistry', c => ({
			register: (name, role) => {
				c.get('SpawnManager').registerSpawnRole(name, role as SpawnRole);
			},
		}));
		container.set('CombatManager', () => new CombatManager());
		container.set('HelpReport', () => new HelpReport());
		container.set('FunnelManager', () => new FunnelManager());
		container.set('LabManager', () => new LabManager());
		container.set('NavMesh', () => new NavMesh());
		container.set('PlayerIntelManager', () => new PlayerIntelManager());
		container.set('ProcessReport', () => new ProcessReport());
		container.set('ReclaimManager', () => new ReclaimManager());
		container.set('RemoteMinePrioritizer', (c) => new RemoteMinePrioritizer(
			c.get('RoomStatus'),
			c.get('SquadManager'),
			c.get('RemotePathManager'),
		));
		container.set('RemotePathManager', () => new RemotePathManager());
		container.set('ReportManager', () => new ReportManager());
		container.set('ResourceInformation', () => new ResourceInformation());
		container.set('ResourceLevelManager', (c) => new ResourceLevelManager(
			c.get('ResourceInformation'),
		));
		container.set('ResourcesReport', () => new ResourcesReport());
		container.set('RolesReport', () => new RolesReport());
		container.set('RoomManagerFactory', () => new RoomManagerFactory());
		container.set('RoomPolicy', () => new RoomPolicy());
		container.set('RoomSignGenerator', () => new RoomSignGenerator());
		container.set('RoomSignManager', (c) => new RoomSignManager(c.get('RoomSignGenerator')));
		container.set('RoomsReport', (c) => new RoomsReport(c.get('FunnelManager')));
		container.set('RoomStatus', () => new RoomStatus());
		container.set('ShardPolicy', () => new ShardPolicy());
		container.set('SquadManager', () => new SquadManager(Squad));
		container.set('TradeRouteManager', (c) => new TradeRouteManager(c.get('ResourceLevelManager')));
		container.set('TrafficManager', () => new TrafficManager());

		container.set('CreepManager', () => new CreepManager());
		container.set('SpawnManager', () => new SpawnManager());
	},
	creepRoles: {
		brawler: () => new brawlerRole(),
		'squad-brawler': () => new squadBrawlerRole(),
		builder: () => new builderRole(),
		'builder.mines': () => new mineBuilderRole(),
		'builder.remote': () => new remoteBuilderRole(),
		claimer: () => new claimerRole(),
		dismantler: () => new dismantlerRole(),
		guardian: () => new guardianRole(),
		harvester: () => new harvesterRole(),
		'harvester.deposit': () => new depositHarvesterRole(),
		'harvester.power': () => new powerHarvesterRole(),
		'harvester.remote': () => new remoteHarvesterRole(),
		'hauler.power': () => new powerHaulerRole(),
		'hauler.relay': () => new relayHaulerRole(),
		helper: () => new helperRole(),
		mule: () => new muleRole(),
		scout: () => new scoutRole(),
		skKiller: () => new skKillerRole(),
		'squad-civilian': () => new squadCivilianRole(),
		transporter: () => new transporterRole(),
		unassigned: () => new unassignedRole(),
		upgrader: () => new upgraderRole(),
	},
	spawnRoles: {
		brawler: () => new brawlerSpawnRole(),
		builder: () => new builderSpawnRole(),
		dismantler: () => new dismantlerSpawnRole(),
		harvester: () => new harvesterSpawnRole(),
		'harvester.deposit': () => new depositHarvesterSpawnRole(),
		'harvester.minerals': () => new mineralHarvesterSpawnRole(),
		'harvester.power': () => new powerHarvesterSpawnRole(),
		'hauler.power': () => new powerHaulerSpawnRole(),
		helper: () => new helperSpawnRole(),
		mule: () => new muleSpawnRole(),
		reclaim: () => new reclaimSpawnRole(),
		'remote-mine': () => new remoteMiningSpawnRole(),
		'remote-mine-defense': () => new remoteMineDefenseSpawnRole(),
		'room-defense': () => new roomDefenseSpawnRole(),
		scout: () => new scoutSpawnRole(),
		squad: () => new squadSpawnRole(),
		'squad-civilian': () => new squadCivilianSpawnRole(),
		transporter: () => new transporterSpawnRole(),
		upgrader: () => new upgraderSpawnRole(),
	},
	processes: [
		{id: 'init', process: InitProcess, phase: 'init', priority: PROCESS_PRIORITY_ALWAYS},
		{id: 'creeps', process: CreepsProcess, phase: 'creeps', priority: PROCESS_PRIORITY_ALWAYS},
		{id: 'rooms', process: RoomsProcess, phase: 'rooms', priority: PROCESS_PRIORITY_ALWAYS},
		{
			id: 'strategy.scout',
			process: ScoutProcess,
			phase: 'rooms',
			priority: PROCESS_PRIORITY_LOW,
			interval: () => hivemind.settings.get('scoutProcessInterval'),
			requireSegments: true,
		},
		{id: 'map-visuals', process: MapVisualsProcess, phase: 'visuals', priority: PROCESS_PRIORITY_ALWAYS},
		{id: 'heap-visuals', process: HeapVisualsProcess, phase: 'visuals', priority: PROCESS_PRIORITY_ALWAYS},
		{id: 'allies', process: AlliesProcess, phase: 'visuals', priority: PROCESS_PRIORITY_ALWAYS},
	],
	hooks: {
		start() {
			gatherCpuStats();
			runCleanup();
		},
		end: showDebug,
		onGlobalReset() {
			balancer.init();
		},
		onMemoryReparse: clearHeapMemory,
	},
});
