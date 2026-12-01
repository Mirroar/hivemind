// Make sure game object prototypes are enhanced.
// eslint-disable-next-line import/no-unassigned-import
import '@hivemind-bot/standard/globals';

import {createBot} from '@hivemind-bot/core';
import {standardPlugins} from '@hivemind-bot/standard/standard-plugins';
import localPlugins from './plugins.local';
import localRelations from './relations.local';
import localSettings from './settings.local';

export const {loop} = createBot([...standardPlugins, ...localPlugins], {settings: localSettings, relations: localRelations});
