#!/usr/bin/env node

/**
 * Fails if the public source tree still references private code.
 *
 * Scans tracked and untracked-but-not-ignored files below the source
 * directories of the packages (see `scripts/lib/layout.cjs`; so ignored files like
 * `*.local.ts` never count) and the repository configuration (`.gitignore`,
 * `tsconfig*.json`) for references to the private bot, the bad apple feature and
 * the private combat library. Also fails if `scripts/capture` still exists.
 *
 * Usage: node scripts/check-no-private.cjs
 */

const {execFileSync} = require('child_process');
const fs = require('fs');
const path = require('path');
const layout = require('./lib/layout.cjs');

const {root} = layout;
const pattern = 'warmind|bad[-_ ]?apple|screeps-combat';

const hits = [];

try {
	const output = execFileSync('git', ['grep', '--untracked', '-n', '-i', '-E', pattern, '--', ...layout.sourceRoots(), '.gitignore', ':(glob)**/tsconfig*.json'], {cwd: root, encoding: 'utf8'});
	for (const line of output.split('\n')) {
		if (line) hits.push(line);
	}
}
catch (error) {
	// `git grep` exits with 1 when nothing matched.
	if (error.status !== 1) throw error;
}

if (fs.existsSync(path.join(root, 'scripts', 'capture'))) {
	hits.push('scripts/capture: private capture tooling is still present');
}

if (hits.length > 0) {
	const files = new Set(hits.map(hit => hit.split(':')[0]));
	console.error('Private references found in public tree (' + hits.length + ' hits in ' + files.size + ' files):');
	for (const hit of hits) console.error(' - ' + hit);
	process.exit(1);
}

console.log('No private references in public tree.');
