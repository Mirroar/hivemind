/**
 * Questions the standard bot asks about shards that plugins may want to
 * answer differently. A plugin overrides the `ShardPolicy` service with a
 * subclass to change the answers.
 */
export default class ShardPolicy {
	/**
	 * Additional CPU a shard needs on top of the standard estimate.
	 */
	getExtraCpuNeeded(_shardName: string): number {
		return 0;
	}
}
