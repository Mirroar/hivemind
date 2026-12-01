/**
 * Side-effect imports every bot built on the standard plugins needs.
 *
 * Import this module (for its effects only) as the first import of a bot's
 * entry point. It enhances the game object prototypes and loads the console
 * managers. These modules are not referenced by anything else, so a bundler
 * would drop them without an explicit import.
 */

/* eslint-disable import/no-unassigned-import */
import './prototype/construction-site';
import './prototype/cost-matrix';
import './prototype/creep';
import './prototype/room';
import './prototype/structure';

import './manager.military';
import './manager.source';
/* eslint-enable import/no-unassigned-import */
