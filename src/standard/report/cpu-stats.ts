import hivemind from '@hivemind-bot/core/hivemind';
import stats from '@hivemind-bot/core/utils/stats';

/**
 * Gathers CPU stats for periodic reports.
 */
export default function gatherCpuStats() {
	if (!Memory.strategy) return;
	if (!Memory.strategy.reports) return;
	if (!Memory.strategy.reports.data) return;
	if (!Memory.strategy.reports.data.cpu) Memory.strategy.reports.data.cpu = {};

	const memory = Memory.strategy.reports.data.cpu;
	memory.totalTicks = (memory.totalTicks || 0) + 1;
	memory.bucket = (memory.bucket || 0) + Game.cpu.bucket;
	memory.cpu = (memory.cpu || 0) + (stats.getStat('cpu_total', 1) || 0);
	memory.cpuTotal = (memory.cpuTotal || 0) + Game.cpu.limit;

	if (hivemind.hasGlobalReset) {
		memory.globalResets = (memory.globalResets || 0) + 1;
		hivemind.hasGlobalReset = false;
	}
}
