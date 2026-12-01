// Make sure game object prototypes are enhanced.
// eslint-disable-next-line import/no-unassigned-import
import '@hivemind-bot/standard/globals';

import {createBot} from '@hivemind-bot/core';
import {standardPlugins} from '@hivemind-bot/standard/standard-plugins';
import examplePlugin from './example-plugin';

export const {loop} = createBot([...standardPlugins, examplePlugin]);
