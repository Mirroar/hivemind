/**
 * Settings of the standard bot.
 *
 * The settings manager itself lives in core and only declares the settings
 * core needs. Everything else is declared here, next to the defaults in
 * `settings.default.ts`.
 */
interface SettingsObject {
	allowBuyingEnergy: boolean;
	allowBuyingPixels: boolean;
	allowSellingOps: boolean;
	allowSellingPower: boolean;
	automaticallyUpgradePowerCreeps: boolean;
	constructFactories: boolean;
	constructLabs: boolean;
	constructNukers: boolean;
	constructObservers: boolean;
	constructPowerSpawns: boolean;
	constructRoadsUnderRamparts: boolean;
	depositMineRoomFilter?: (roomName: string) => boolean;
	disableMapVisuals: boolean;
	disableRoomVisuals: boolean;
	dismantleUnwantedRamparts: boolean;
	enableDepositMining: boolean;
	enablePowerMining: boolean;
	enableCreatingTradeOrders: boolean;
	enableTradeManagement: boolean;
	expansionMaxRoomDistance: number;
	expansionMinRoomDistance: number;
	expansionRoomFilter?: (roomName: string) => boolean;
	expansionScoreBonusHighwayExit: number;
	expansionScoreCacheDuration: number;
	expansionTargets?: string[];
	highwayScoutInterval: number;
	maxDepositCooldown: number;
	maxExpansionCpuPerTick: number;
	maxOwnedRooms?: number;
	maxRangeForDepositMining: number;
	maxRangeForPowerMining: number;
	maxRemoteMinePathLength: number;
	maxRemoteMineRoomDistance: number;
	maxRoomPrioritizationCpuPerTick: number;
	maxScoutsPerRoom: number;
	maxVisitorsPerUser: number;
	maxWallHealth: Record<number, number>;
	minCutRampartDistance: number;
	minEnergyForDepositMining: number;
	minEnergyForNuker: number;
	minEnergyForPowerHarvesting: number;
	minEnergyForPowerProcessing: number;
	minEnergyToUpgradeAtRCL8: number;
	minOwnedRooms?: number;
	minRclForDepositMining: number;
	minRclForPowerMining: number;
	minWallIntegrity: number;
	notifyFactoryProduction: boolean;
	operatorEachRoom: false | number;
	operatorNames: string[];
	powerBankMinAmount: number;
	powerCreepUpgradeCheckInterval: number;
	powerMineCreepPriority: number;
	powerMineRoomFilter?: (roomName: string) => boolean;
	powerMiningCheckInterval: number;
	powerPriorities: PowerConstant[];
	powerProcessingEnergyRatio: number;
	prioritizeFactoryLevels: boolean;
	prioritizeFunnelingToRCL8: boolean;
	rampartWhitelistedUsers: string[];
	recordRoomStats: boolean;
	// Remaining safe mode ticks above which building towers and ramparts is delayed.
	safemodeBuildBuffer: number;
	remoteMineRoomFilter?: (roomName: string) => boolean;
	showHeapVisuals: boolean;
	roomIntelCacheDuration: number;
	roomScoutInterval: number;
	scoutProcessInterval: number;
	scoutSpawnPriority: number;
	terminalConnectionCacheDuration?: number;
	visualizeCreepMovement: boolean;
	visualizeNavMesh: boolean;
	visualizeRemoteMines: boolean;
	visualizeRoomPlan: boolean;
	visualizeSpawnQueue: boolean;
}
