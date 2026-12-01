#!/usr/bin/env node

/**
 * Enforces the layering rule `standard -> core`: no file of the core layer may
 * import (value or type) anything outside core.
 *
 * Before the split into `src/core` and `src/standard` the core layer is the
 * list in `scripts/layers.json`; afterwards it is everything below `src/core`.
 *
 * Usage: node scripts/check-layers.cjs
 */

const fs = require('fs');
const path = require('path');
const {scanSpecifiers, createResolver, loadCoreFiles} = require('./lib/resolve-imports.cjs');

const root = path.join(__dirname, '..');
const srcRoot = path.join(root, 'src');
const rel = file => path.relative(srcRoot, file);

const {split, files: coreFiles, problems} = loadCoreFiles(root);

const resolve = createResolver({srcRoot, baseUrl: !split});

for (const file of coreFiles) {
	for (const {spec, typeOnly} of scanSpecifiers(file, fs.readFileSync(file, 'utf8'))) {
		const target = resolve(file, spec);
		if (target === null) {
			if (spec.startsWith('.') || spec.startsWith('@hivemind-bot/')) problems.push(rel(file) + ' -> ' + spec + ' (unresolved)');
			continue;
		}

		if (typeof target === 'object') {
			problems.push(rel(file) + ' -> ' + rel(target.local) + (typeOnly ? ' (type)' : ' (value)') + ' [local file]');
		}
		else if (!coreFiles.has(target)) {
			problems.push(rel(file) + ' -> ' + rel(target) + (typeOnly ? ' (type)' : ' (value)'));
		}
	}
}

if (problems.length > 0) {
	console.error('Layer check FAILED: core must not depend on standard code (' + problems.length + ' problems):');
	for (const problem of problems) console.error(' - ' + problem);
	process.exit(1);
}

console.log('Layer check passed: ' + coreFiles.size + ' core files only depend on core.');
