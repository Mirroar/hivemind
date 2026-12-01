// Make sure game object prototypes are enhanced.
import '@hivemind-bot/standard/prototype/construction-site';
import '@hivemind-bot/standard/prototype/cost-matrix';
import '@hivemind-bot/standard/prototype/creep';
import '@hivemind-bot/standard/prototype/room';
import '@hivemind-bot/standard/prototype/structure';

/* eslint-disable import/no-unassigned-import */
import '@hivemind-bot/standard/manager.military';
import '@hivemind-bot/standard/manager.source';
/* eslint-enable import/no-unassigned-import */

import {createBot} from '@hivemind-bot/core';
import {standardPlugins} from '@hivemind-bot/standard/standard-plugins';
import localPlugins from './plugins.local';
import localRelations from './relations.local';
import localSettings from './settings.local';

export const {loop} = createBot([...standardPlugins, ...localPlugins], {settings: localSettings, relations: localRelations});
