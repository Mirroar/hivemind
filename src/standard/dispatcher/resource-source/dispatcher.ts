import Dispatcher from '../dispatcher';

import ContainerSource from './container';
import DropSource from './drop';
import FactorySource from './factory';
import GraveSource from './grave';
import LabSource from './lab';
import LinkSource from './link';
import OverfullExtensionSource from './overfull-extension';
import StorageSource from './storage';

declare global {
	interface ResourceSourceTask extends Task {
		resourceType: ResourceConstant;
		amount?: number;
	}

	interface ResourceSourceContext {
		resourceType?: ResourceConstant;
		creep: Creep;
	}
}

export default class ResourceSourceDispatcher extends Dispatcher<ResourceSourceTask, ResourceSourceContext> {
	constructor(readonly room: Room) {
		super();
		this.addProvider(new ContainerSource(room));
		this.addProvider(new DropSource(room));
		this.addProvider(new FactorySource(room));
		this.addProvider(new GraveSource(room));
		this.addProvider(new LabSource(room));
		this.addProvider(new LinkSource(room));
		this.addProvider(new OverfullExtensionSource(room));
		this.addProvider(new StorageSource(room));
	}
}
