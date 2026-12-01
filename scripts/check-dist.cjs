#!/usr/bin/env node

/**
 * Checks the compiled output of the library packages (`packages/<pkg>/dist`,
 * built by `scripts/build-packages.cjs`):
 *  1. every source module has a `.js` and a `.d.ts`; every ambient `.d.ts` of
 *     `src` is copied byte-identically,
 *  2. core's output never references standard (not even types) or leaves `dist`,
 *  3. every specifier in the output resolves to a file of the output,
 *  4. no TypeScript source and no source map is in `dist`.
 *
 * Usage: node scripts/check-dist.cjs
 */

const fs = require('fs');
const path = require('path');
const layout = require('./lib/layout.cjs');
const {SCOPE, scanSpecifiers} = require('./lib/resolve-imports.cjs');

const {root} = layout;
const problems = [];
const rel = file => path.relative(root, file);

function listAll(dir) {
	const result = [];
	(function walk(current) {
		for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
			const full = path.join(current, entry.name);
			if (entry.isDirectory()) walk(full);
			else result.push(full);
		}
	})(dir);
	return result.sort();
}

const libraries = ['core', 'standard'];
const distFiles = {};

for (const name of libraries) {
	const srcDir = layout.srcDir(name);
	const distDir = layout.distDirOf(name);
	if (!fs.existsSync(distDir)) {
		problems.push(rel(distDir) + ': missing (run npm run build:packages)');
		continue;
	}

	distFiles[name] = listAll(distDir);
	const present = new Set(distFiles[name]);

	// 1. Every module compiled, every ambient declaration copied.
	for (const file of listAll(srcDir)) {
		if (/\.local\.ts$/.test(file) || !file.endsWith('.ts')) continue;

		const relative = path.relative(srcDir, file);
		const target = path.join(distDir, relative);
		if (file.endsWith('.d.ts')) {
			if (!present.has(target)) problems.push(rel(target) + ': ambient declaration was not copied');
			else if (!fs.readFileSync(file).equals(fs.readFileSync(target))) problems.push(rel(target) + ': differs from ' + rel(file));
			continue;
		}

		const base = target.replace(/\.ts$/, '');
		if (!present.has(base + '.js')) problems.push(rel(base + '.js') + ': missing');
		if (!present.has(base + '.d.ts')) problems.push(rel(base + '.d.ts') + ': missing');
	}

	// 4. Nothing but compiled files.
	for (const file of distFiles[name]) {
		if (file.endsWith('.map')) problems.push(rel(file) + ': source maps must not be shipped');
		else if (file.endsWith('.ts') && !file.endsWith('.d.ts')) problems.push(rel(file) + ': TypeScript source in dist');
	}
}

// 2. + 3. Specifiers of the output.
function resolvesInDist(distName, from, spec) {
	const present = new Set(distFiles[distName] || []);
	let base;
	if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
	else if (spec === SCOPE + '/' + distName) base = path.join(layout.distDirOf(distName), 'index');
	else base = path.join(layout.distDirOf(distName), spec.slice((SCOPE + '/' + distName + '/').length));

	const isDeclaration = from.endsWith('.d.ts');
	const ext = isDeclaration ? '.d.ts' : '.js';
	return [base + ext, path.join(base, 'index' + ext)].some(candidate => present.has(candidate));
}

for (const name of libraries) {
	if (!distFiles[name]) continue;
	const distDir = layout.distDirOf(name);

	for (const file of distFiles[name]) {
		if (!/\.(js|d\.ts)$/.test(file)) continue;

		for (const {spec} of scanSpecifiers(file, fs.readFileSync(file, 'utf8'))) {
			if (spec.startsWith('.')) {
				const target = path.resolve(path.dirname(file), spec);
				if (target !== distDir && !target.startsWith(distDir + path.sep)) {
					problems.push(rel(file) + ': relative import "' + spec + '" leaves dist');
				}
				else if (!resolvesInDist(name, file, spec)) {
					problems.push(rel(file) + ': "' + spec + '" does not resolve to a file in dist');
				}

				continue;
			}

			if (!spec.startsWith(SCOPE + '/')) continue;

			const target = spec.split('/')[1];
			if (name === 'core' && target !== 'core') {
				problems.push(rel(file) + ': core must not reference "' + spec + '"');
			}
			else if (target === 'standard' && name === 'standard') {
				problems.push(rel(file) + ': imports its own package by name ("' + spec + '")');
			}
			else if (target === 'core' && distFiles.core && !resolvesInDist('core', file, spec)) {
				problems.push(rel(file) + ': "' + spec + '" does not resolve to a file in core/dist');
			}
		}
	}
}

if (problems.length > 0) {
	console.error('Dist check FAILED (' + problems.length + ' problems):');
	for (const problem of problems) console.error(' - ' + problem);
	process.exit(1);
}

console.log('Dist check passed: ' + libraries.map(name => name + ' ' + distFiles[name].length + ' files').join(', ') + '.');
