#!/usr/bin/env node

/**
 * Compiles the library packages (`core`, then `standard`) to `packages/<pkg>/dist`:
 * ES2017 modules plus declarations, one file per source module, so the deep
 * specifiers (`@hivemind-bot/core/utils/cache`) stay valid for consumers.
 *
 * Ambient declaration files (`*.d.ts` in `src`) are not emitted by `tsc`, they
 * are copied to the same relative path in `dist`.
 *
 * Usage: node scripts/build-packages.cjs [--no-clean]
 */

const {execFileSync} = require('child_process');
const fs = require('fs');
const path = require('path');
const layout = require('./lib/layout.cjs');
const {listFiles} = require('./lib/resolve-imports.cjs');

const tsc = require.resolve('typescript/bin/tsc');
const clean = !process.argv.includes('--no-clean');

function copyAmbientDeclarations(name) {
	const srcDir = layout.srcDir(name);
	const distDir = layout.distDirOf(name);
	for (const file of listFiles(srcDir).filter(file => file.endsWith('.d.ts'))) {
		const target = path.join(distDir, path.relative(srcDir, file));
		fs.mkdirSync(path.dirname(target), {recursive: true});
		fs.copyFileSync(file, target);
	}
}

for (const name of ['core', 'standard']) {
	const distDir = layout.distDirOf(name);
	if (clean) fs.rmSync(distDir, {recursive: true, force: true});

	console.log('Compiling ' + name + ' ...');
	try {
		execFileSync(process.execPath, [tsc, '-p', path.join(layout.packageDir(name), 'tsconfig.build.json')], {stdio: 'inherit'});
	}
	catch {
		console.error('Compiling ' + name + ' FAILED');
		process.exit(1);
	}

	copyAmbientDeclarations(name);
}

console.log('Packages compiled.');
