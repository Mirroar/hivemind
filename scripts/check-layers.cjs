#!/usr/bin/env node

/**
 * Enforces the layering rule `standard -> core`: no file of the core layer may
 * import (value or type) anything outside core.
 *
 * The core layer is everything below the core source directory, see
 * `scripts/lib/layout.cjs`.
 *
 * Usage: node scripts/check-layers.cjs
 */

const fs = require('fs');
const path = require('path');
const {scanSpecifiers, createResolver, loadCoreFiles} = require('./lib/resolve-imports.cjs');
const layout = require('./lib/layout.cjs');

const {root} = layout;
const rel = file => path.relative(root, file);

const {files: coreFiles, problems} = loadCoreFiles();

const resolve = createResolver({
	srcRoot: layout.srcDir('bot'),
	baseUrl: false,
	packageRoots: {core: layout.srcDir('core'), standard: layout.srcDir('standard')},
});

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
