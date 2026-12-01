#!/usr/bin/env node

/**
 * Checks the compiled output of the library packages (`packages/<pkg>/dist`,
 * built by `scripts/build-packages.cjs`):
 *  1. every source module has a `.js` and a `.d.ts`; every ambient `.d.ts` of
 *     `src` is copied byte-identically,
 *  2. core's output never references standard (not even types) or leaves `dist`,
 *  3. every specifier in the output resolves to a file of the output,
 *  4. no TypeScript source and no source map is in `dist`,
 *  5. the generated `exports` entries of the manifests are up to date, and
 *     every `@hivemind-bot/<pkg>/<path>` specifier used by any source resolves
 *     through the target's `exports` (JS) and `typesVersions` (types) to a file,
 *  6. the entry modules reference the ambient declarations and
 *     `all-declarations.d.ts` (consumers get the Screeps API, the Profiler
 *     typings, the setting keys and every other global augmentation without any
 *     tsconfig `include`), and that file references every declaration of the
 *     package,
 *  7. the tarballs (`npm pack --dry-run`) contain exactly the intended files.
 *
 * Usage: node scripts/check-dist.cjs [--no-tarballs]
 *
 * Needs `npm run build:packages` and, for the bot tarball, `npm run build`.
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

// 5. exports and typesVersions.
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function dirsWithIndex(distDir) {
	const result = [];
	(function walk(current) {
		for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
			if (!entry.isDirectory()) continue;
			const full = path.join(current, entry.name);
			if (fs.existsSync(path.join(full, 'index.js'))) result.push(path.relative(distDir, full).split(path.sep).join('/'));
			walk(full);
		}
	})(distDir);
	return result.sort();
}

/** Node's resolution of a subpath (`./x/y`) through an `exports` map of strings. */
function resolveExport(exportsMap, subpath) {
	if (typeof exportsMap[subpath] === 'string') return exportsMap[subpath];

	let best = null;
	for (const key of Object.keys(exportsMap)) {
		const star = key.indexOf('*');
		if (star < 0) continue;

		const prefix = key.slice(0, star);
		const suffix = key.slice(star + 1);
		if (subpath.startsWith(prefix) && subpath.endsWith(suffix) && subpath.length >= key.length - 1 && (!best || prefix.length > best.prefix.length)) {
			best = {key, prefix, match: subpath.slice(prefix.length, subpath.length - suffix.length)};
		}
	}

	return best ? exportsMap[best.key].replace('*', best.match) : null;
}

const manifests = {};
for (const name of libraries) {
	manifests[name] = readJson(path.join(layout.packageDir(name), 'package.json'));
	if (!distFiles[name]) continue;

	const exportsMap = manifests[name].exports || {};
	const expected = dirsWithIndex(layout.distDirOf(name)).map(directory => './' + directory);
	const actual = Object.keys(exportsMap).filter(key => !key.includes('*') && key !== '.' && key !== './package.json');
	if (JSON.stringify(expected) !== JSON.stringify(actual)) {
		problems.push('packages/' + name + '/package.json: generated "exports" entries are stale (expected ' + JSON.stringify(expected) + ', run npm run build:packages)');
	}
}

const packageNames = new Map(libraries.map(name => [manifests[name].name, name]));
const checkedSpecifiers = new Set();
for (const name of layout.sourceRoots().map(dir => dir)) {
	for (const file of require('./lib/resolve-imports.cjs').listFiles(path.join(root, name))) {
		if (/\.local\.ts$/.test(file)) continue;

		for (const {spec} of scanSpecifiers(file, fs.readFileSync(file, 'utf8'))) {
			if (!spec.startsWith(SCOPE + '/') || checkedSpecifiers.has(spec)) continue;
			checkedSpecifiers.add(spec);

			const parts = spec.split('/');
			const packageName = parts.slice(0, 2).join('/');
			const library = packageNames.get(packageName);
			if (!library || !distFiles[library]) continue;

			const subpath = parts.length > 2 ? './' + parts.slice(2).join('/') : '.';
			const target = resolveExport(manifests[library].exports || {}, subpath);
			if (!target || !fs.existsSync(path.join(layout.packageDir(library), target))) {
				problems.push('"' + spec + '" does not resolve through the exports of ' + packageName + (target ? ' (missing ' + target + ')' : ''));
			}

			const typeBase = parts.length > 2 ? path.join(layout.distDirOf(library), parts.slice(2).join('/')) : path.join(layout.distDirOf(library), 'index');
			if (!fs.existsSync(typeBase + '.d.ts') && !fs.existsSync(path.join(typeBase, 'index.d.ts'))) {
				problems.push('"' + spec + '" has no declaration file in ' + packageName);
			}
		}
	}
}

for (const name of libraries) {
	// TypeScript 4.4 ignores `exports`: deep specifiers go through `typesVersions`
	// (modules, then directory indexes), and so does the `types` entry of core.
	const mapping = ((manifests[name].typesVersions || {})['*'] || {});
	if (JSON.stringify(mapping['*']) !== JSON.stringify(['dist/*', 'dist/*/index.d.ts'])) problems.push('packages/' + name + '/package.json: typesVersions must map "*" to dist/* and dist/*/index.d.ts');
	if (name === 'core' && JSON.stringify(mapping['dist/index.d.ts']) !== JSON.stringify(['dist/index.d.ts'])) problems.push('packages/core/package.json: typesVersions must keep the types entry dist/index.d.ts');
}

// 6. Ambient declarations are referenced from the entry modules.
const references = {
	'core/index.d.ts': ['screeps-api.d.ts', 'utils/Profiler/typings.d.ts', 'all-declarations.d.ts'],
	'standard/globals.d.ts': ['settings.d.ts', 'all-declarations.d.ts'],
	'standard/standard-plugins/index.d.ts': ['settings.d.ts', 'all-declarations.d.ts'],
};
for (const [entry, expected] of Object.entries(references)) {
	const [name, ...parts] = entry.split('/');
	const file = path.join(layout.distDirOf(name), ...parts);
	if (!fs.existsSync(file)) continue;

	const found = [...fs.readFileSync(file, 'utf8').matchAll(/^\/\/\/ <reference path="([^"]+)" \/>$/gm)].map(match => path.resolve(path.dirname(file), match[1]));
	for (const declaration of expected) {
		const target = path.join(layout.distDirOf(name), declaration);
		if (!found.includes(target)) problems.push(rel(file) + ': must reference ' + declaration);
		else if (!fs.existsSync(target)) problems.push(rel(file) + ': referenced ' + declaration + ' does not exist');
	}
}

for (const name of libraries) {
	const all = path.join(layout.distDirOf(name), 'all-declarations.d.ts');
	if (!fs.existsSync(all)) continue;

	const referenced = new Set([...fs.readFileSync(all, 'utf8').matchAll(/^\/\/\/ <reference path="([^"]+)" \/>$/gm)].map(match => path.resolve(path.dirname(all), match[1])));
	for (const file of distFiles[name].filter(file => file.endsWith('.d.ts') && file !== all)) {
		if (!referenced.has(file)) problems.push(rel(all) + ': does not reference ' + rel(file));
	}
}

// 7. Tarball contents.
if (!process.argv.includes('--no-tarballs')) {
	const {execFileSync} = require('child_process');
	const allowedLibrary = /^(dist\/.+\.(js|d\.ts)|package\.json|README\.md|LICENSE|CHANGELOG\.md)$/;
	const docs = ['README.md', 'LICENSE', 'CHANGELOG.md'];
	const expectedBot = new Set(['dist/main.js', 'package.json', ...docs]);

	for (const name of Object.keys(layout.packageDirs)) {
		const packageDir = layout.packageDir(name);
		if (name === 'bot' && !fs.existsSync(path.join(packageDir, 'dist', 'main.js'))) {
			problems.push(rel(path.join(packageDir, 'dist', 'main.js')) + ': missing (run npm run build) - cannot check the bot tarball');
			continue;
		}

		// The same files `prepack` copies; they are gitignored.
		for (const file of docs) fs.copyFileSync(path.join(root, file), path.join(packageDir, file));

		// npm 8 runs `prepack` even for a dry run and prints its output to stdout
		// before the JSON, so the JSON is taken from the last line that opens it.
		let output;
		try {
			output = execFileSync('npm', ['pack', '--dry-run', '--json'], {cwd: packageDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
			output = output.slice(output.lastIndexOf('\n[') + 1);
		}
		catch (error) {
			problems.push('npm pack --dry-run failed in ' + rel(packageDir));
			continue;
		}

		const files = JSON.parse(output)[0].files.map(file => file.path);
		const label = manifestName => 'tarball of ' + manifestName;
		if (name === 'bot') {
			for (const file of files) if (!expectedBot.has(file)) problems.push(label('screeps-bot-hivemind') + ': unexpected file ' + file);
			for (const file of expectedBot) if (!files.includes(file)) problems.push(label('screeps-bot-hivemind') + ': missing ' + file);
		}
		else {
			const packageManifest = manifests[name];
			for (const file of files) if (!allowedLibrary.test(file)) problems.push(label(packageManifest.name) + ': unexpected file ' + file);
			for (const file of ['package.json', ...docs, 'dist/index.js', 'dist/index.d.ts']) {
				if (name === 'standard' && file.startsWith('dist/index')) continue;
				if (!files.includes(file)) problems.push(label(packageManifest.name) + ': missing ' + file);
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
