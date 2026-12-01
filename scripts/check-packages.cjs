#!/usr/bin/env node

/**
 * Checks the invariants of the npm workspace packages (`packages/*`):
 *  - the root `workspaces` field covers every package directory,
 *  - all packages have a name and the same version (lockstep versioning),
 *  - no package declares `sideEffects` at all (never `false`: prototype modules
 *    and other side-effect-only imports must survive tree-shaking),
 *  - every package is public (`publishConfig.access`, no `private`) and lists `files`,
 *  - every `@hivemind-bot/<x>` import (type imports included) is declared in
 *    the importing package's `dependencies`, and every declared one is used;
 *    core declares none; the declared range is exactly the other package's
 *    version (so npm keeps linking the workspace package after a lockstep
 *    version bump),
 *  - every other third-party import is declared in the importing package's
 *    `dependencies`,
 *  - no relative import leaves its package.
 *
 * Gitignored override files (`*.local.ts`) are not part of the public tree and
 * are skipped.
 *
 * Usage: node scripts/check-packages.cjs
 */

const fs = require('fs');
const {builtinModules} = require('module');
const path = require('path');
const layout = require('./lib/layout.cjs');
const {SCOPE, listFiles, scanSpecifiers} = require('./lib/resolve-imports.cjs');

const {root} = layout;
const problems = [];
const rel = file => path.relative(root, file);
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

const rootManifest = readJson(path.join(root, 'package.json'));
const names = Object.keys(layout.packageDirs);

// Every directory below `packages/` must be one of the known packages and be
// covered by the root `workspaces`.
const workspaces = rootManifest.workspaces || [];
if (!workspaces.includes('packages/*')) problems.push('root package.json: "workspaces" must contain "packages/*"');
const packagesRoot = path.dirname(layout.packageDir(names[0]));
for (const entry of fs.readdirSync(packagesRoot, {withFileTypes: true})) {
	if (entry.isDirectory() && !names.includes(entry.name)) problems.push('packages/' + entry.name + ': unknown package (add it to scripts/lib/layout.cjs)');
}

const manifests = {};
for (const name of names) {
	const file = path.join(layout.packageDir(name), 'package.json');
	if (!fs.existsSync(file)) {
		problems.push(rel(file) + ': missing');
		continue;
	}

	manifests[name] = readJson(file);
	const manifest = manifests[name];
	if (!manifest.name) problems.push(rel(file) + ': "name" is missing');
	if (!manifest.version) problems.push(rel(file) + ': "version" is missing');
	if ('sideEffects' in manifest) problems.push(rel(file) + ': "sideEffects" must not be declared (never false, omit it): false would let tree-shaking drop prototype modules');
	if (manifest.private) problems.push(rel(file) + ': must be published, remove "private"');
	if (!manifest.publishConfig || manifest.publishConfig.access !== 'public') problems.push(rel(file) + ': publishConfig.access must be "public"');
	if (!Array.isArray(manifest.files)) problems.push(rel(file) + ': "files" is missing');
}

const versions = new Set(Object.values(manifests).map(manifest => manifest.version));
if (versions.size > 1) {
	problems.push('versions differ (lockstep versioning): ' + Object.entries(manifests).map(([name, manifest]) => name + '=' + manifest.version).join(', '));
}

const packageNames = new Map(Object.entries(manifests).map(([name, manifest]) => [manifest.name, name]));

for (const name of Object.keys(manifests)) {
	const manifest = manifests[name];
	const packageDir = layout.packageDir(name);
	// The bot is bundled, so it needs the libraries only at build time.
	const dependencies = name === 'bot' ? {...manifest.devDependencies, ...manifest.dependencies} : (manifest.dependencies || {});
	const used = new Set();

	const files = listFiles(layout.srcDir(name)).filter(file => !/\.local\.ts$/.test(file));
	for (const file of files) {
		for (const {spec} of scanSpecifiers(file, fs.readFileSync(file, 'utf8'))) {
			if (spec.startsWith('.')) {
				const target = path.resolve(path.dirname(file), spec);
				if (target !== packageDir && !target.startsWith(packageDir + path.sep)) {
					problems.push(rel(file) + ': relative import "' + spec + '" leaves package ' + manifest.name);
				}

				continue;
			}

			const packageName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
			if (builtinModules.includes(packageName)) continue;

			if (packageName.startsWith(SCOPE + '/')) {
				if (packageName === manifest.name) {
					problems.push(rel(file) + ': imports its own package by name ("' + spec + '"), use a relative path');
				}
				else if (!packageNames.has(packageName)) {
					problems.push(rel(file) + ': imports unknown package "' + spec + '"');
				}
				else if (!dependencies[packageName]) {
					problems.push(rel(file) + ': imports "' + spec + '" but ' + manifest.name + ' does not declare ' + packageName + ' in dependencies');
				}

				used.add(packageName);
			}
			else if (!dependencies[packageName]) {
				problems.push(rel(file) + ': imports "' + spec + '" but ' + manifest.name + ' does not declare ' + packageName + ' in dependencies');
			}
			else {
				used.add(packageName);
			}
		}
	}

	for (const dependency of Object.keys(dependencies)) {
		if (!dependency.startsWith(SCOPE + '/')) continue;

		if (!used.has(dependency)) {
			problems.push(rel(path.join(packageDir, 'package.json')) + ': declares ' + dependency + ' but never imports it');
		}

		const target = manifests[packageNames.get(dependency)];
		if (target && dependencies[dependency] !== target.version) {
			problems.push(rel(path.join(packageDir, 'package.json')) + ': ' + dependency + ' is declared as "' + dependencies[dependency] + '", but the workspace package has version ' + target.version);
		}
	}

	if (name === 'bot') {
		for (const dependency of Object.keys(manifest.dependencies || {})) {
			if (dependency.startsWith(SCOPE + '/')) problems.push('bot must declare ' + dependency + ' in devDependencies (the published bundle is self-contained)');
		}
	}

	if (name === 'core') {
		for (const dependency of Object.keys(dependencies)) {
			if (dependency.startsWith(SCOPE + '/')) problems.push('core must not depend on ' + dependency);
		}
	}
}

if (problems.length > 0) {
	console.error('Package check FAILED (' + problems.length + ' problems):');
	for (const problem of problems) console.error(' - ' + problem);
	process.exit(1);
}

console.log('Package check passed: ' + Object.keys(manifests).length + ' packages, versions ' + [...versions].join(', ') + '.');
