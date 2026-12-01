import BayDestination from './bay';
import ContainerDestination from './container';
import Dispatcher from '../dispatcher';
import DropDestination from './drop';
import FactoryDestination from './factory';
import LabDestination from './lab';
import LinkDestination from './link';
import NukerDestination from './nuker';
import PowerSpawnDestination from './power-spawn';
import SpawnDestination from './spawn';
import StorageDestination from './storage';
import TerminalDestination from './terminal';
import TowerDestination from './tower';
import WorkerCreepDestination from './worker-creep';

declare global {
	interface ResourceDestinationTask extends Task {
		resourceType: ResourceConstant;
		amount: number;
	}

	interface ResourceDestinationContext {
		resourceType?: string;
		ignoreStoreContent?: boolean;
		creep: Creep;
	}
}

export default class ResourceDestinationDispatcher extends Dispatcher<ResourceDestinationTask, ResourceDestinationContext> {
	constructor(readonly room: Room) {
		super();
		this.addProvider(new BayDestination(room));
		this.addProvider(new ContainerDestination(room));
		this.addProvider(new DropDestination(room));
		this.addProvider(new FactoryDestination(room));
		this.addProvider(new LabDestination(room));
		this.addProvider(new LinkDestination(room));
		this.addProvider(new NukerDestination(room));
		this.addProvider(new PowerSpawnDestination(room));
		this.addProvider(new SpawnDestination(room));
		this.addProvider(new StorageDestination(room));
		this.addProvider(new TerminalDestination(room));
		this.addProvider(new TowerDestination(room));
		this.addProvider(new WorkerCreepDestination(room));
	}
}
