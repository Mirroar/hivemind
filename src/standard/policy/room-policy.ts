import type RoomManager from '../room/room-manager';
import type RoomVariationBuilder from '../room/planner/variation-builder';

export type ExpansionScoreOverride = {
	score: number;
	reason: string;
};

export type VariationBuilderClass = new (...args: ConstructorParameters<typeof RoomVariationBuilder>) => RoomVariationBuilder;

/**
 * Questions the standard bot asks about rooms that plugins may want to
 * manage differently.
 *
 * The defaults describe a bot without any special rooms. A plugin overrides
 * the `RoomPolicy` service with a subclass to change the answers.
 */
export default class RoomPolicy {
	/**
	 * A room is reserved when a plugin manages it itself. Automation that would
	 * interfere with that stands down.
	 */
	isReserved(_roomName: string): boolean {
		return false;
	}

	/**
	 * Surplus resources should be sent to this room even without terminal pressure.
	 */
	isResourceSink(_roomName: string): boolean {
		return false;
	}

	/**
	 * Replaces the whole expansion score of a room. Returning null computes the
	 * score normally.
	 */
	getExpansionScoreOverride(_roomName: string): ExpansionScoreOverride | null {
		return null;
	}

	/**
	 * Custom room planner variation builder for a room. Returning null uses the
	 * standard choice.
	 */
	getVariationBuilderClass(_roomName: string): VariationBuilderClass | null {
		return null;
	}

	/**
	 * Return true to keep a tile out of the potential room core positions.
	 */
	isCorePositionExcluded(_roomName: string, _x: number, _y: number): boolean {
		return false;
	}

	/**
	 * Called at the end of each of the room manager's construction passes.
	 */
	onRoomStructuresManaged(_roomManager: RoomManager): void {
		// Nothing to do by default.
	}

	/**
	 * A plugin mines this room's minerals, so keeper areas around them must stay
	 * passable.
	 */
	isMineralMiningRoom(_roomName: string): boolean {
		return false;
	}

	/**
	 * Planned location types whose ramparts builders keep repairing.
	 */
	getRepairableRampartLocationTypes(): string[] {
		return ['rampart'];
	}

	/**
	 * Final say on how many hit points a structure should be repaired to.
	 */
	getMaxStructureHits(_structure: Structure, defaultHits: number): number {
		return defaultHits;
	}
}
