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

/**
 * `tsc` keeps `/// <reference path>` lines of declaration files pointing at the
 * source file (`../src/screeps-api.d.ts`). The referenced ambient declarations
 * are copied into `dist`, so the references are redirected there.
 */
function redirectReferences(name) {
	const srcDir = layout.srcDir(name);
	const distDir = layout.distDirOf(name);
	for (const file of listFiles(distDir).filter(file => file.endsWith('.d.ts'))) {
		const text = fs.readFileSync(file, 'utf8');
		const updated = text.replace(/^(\/\/\/ <reference path=")([^"]+)(" \/>)$/gm, (line, before, reference, after) => {
			const target = path.resolve(path.dirname(file), reference);
			if (!target.startsWith(srcDir + path.sep)) return line;

			let relative = path.relative(path.dirname(file), path.join(distDir, path.relative(srcDir, target))).split(path.sep).join('/');
			if (!relative.startsWith('.')) relative = './' + relative;
			return before + relative + after;
		});
		if (updated !== text) fs.writeFileSync(file, updated);
	}
}

/**
 * Rewrites the `exports` map of a package: the root (core only), the `./*`
 * pattern for modules, and one explicit entry for every directory that has an
 * `index.js`, because patterns do not resolve directory specifiers such as
 * `@hivemind-bot/standard/standard-plugins`. Generated, never edit by hand.
 */
function writeExports(name) {
	const distDir = layout.distDirOf(name);
	const manifestFile = path.join(layout.packageDir(name), 'package.json');
	const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));

	const directories = [];
	(function walk(current) {
		for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
			if (!entry.isDirectory()) continue;
			const full = path.join(current, entry.name);
			if (fs.existsSync(path.join(full, 'index.js'))) directories.push(path.relative(distDir, full).split(path.sep).join('/'));
			walk(full);
		}
	})(distDir);

	const exportsMap = {};
	if (name === 'core') exportsMap['.'] = './dist/index.js';
	exportsMap['./*'] = './dist/*.js';
	for (const directory of directories.sort()) exportsMap['./' + directory] = './dist/' + directory + '/index.js';
	exportsMap['./package.json'] = './package.json';

	manifest.exports = exportsMap;
	fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, '\t') + '\n');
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
	redirectReferences(name);
	writeExports(name);
}

console.log('Packages compiled.');
