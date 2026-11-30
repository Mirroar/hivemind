// Make sure game object prototypes are enhanced.
import 'prototype/construction-site';
import 'prototype/cost-matrix';
import 'prototype/creep';
import 'prototype/room';
import 'prototype/structure';

/* eslint-disable import/no-unassigned-import */
import './manager.military';
import './manager.source';
/* eslint-enable import/no-unassigned-import */

import {createBot} from 'plugin';
import {standardPlugins} from 'standard-plugins';
import localPlugins from 'plugins.local';

export const {loop} = createBot([...standardPlugins, ...localPlugins]);
