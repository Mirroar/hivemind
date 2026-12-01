#!/usr/bin/env node

/**
 * Compares the current build (`dist/manifest.json`, `dist/main.js`) with a
 * baseline captured before a refactoring.
 *
 * Usage:
 *   node scripts/check-manifest.cjs [--manifest <file>] [--bundle <file>] [--tolerance 0.03]
 *   node scripts/check-manifest.cjs --capture
 *
 * Baseline files live in `scripts/baseline/`:
 * - manifest.public.json / markers.json: modules and marker strings of the bot.
 * - moves.json: `removed` module ids that may vanish, `addedPrefixes` of modules
 *   that may appear, `renameMaps` (files in this directory with a `moves` object
 *   of old to new paths below `src/`) for modules that were moved since the
 *   baseline was captured, `renamePrefixes` (pairs of an old and a new module id
 *   prefix, applied after the rename maps, e.g. when a directory became a
 *   package) and `markerMinimums` to set the expected count of a marker
 *   (markers whose references were deliberately consolidated or moved).
 */

const fs = require('fs');
const path = require('path');
const layout = require('./lib/layout.cjs');

const {root} = layout;
const baselineDir = path.join(__dirname, 'baseline');

const args = process.argv.slice(2);
function option(name, fallback) {
	const index = args.indexOf('--' + name);
	return index >= 0 ? args[index + 1] : fallback;
}

const manifestPath = path.resolve(root, option('manifest', layout.distDir + '/manifest.json'));
const bundlePath = path.resolve(root, option('bundle', layout.distDir + '/main.js'));
const tolerance = Number.parseFloat(option('tolerance', '0.03'));
const capture = args.includes('--capture');

function readJson(file, fallback) {
	if (!fs.existsSync(file)) return fallback;
	return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function countMarker(bundle, marker) {
	let count = bundle.split('"' + marker + '"').length - 1 + bundle.split('\'' + marker + '\'').length - 1;

	// Terser unquotes object keys that are valid identifiers: `{reclaim:...}`.
	if (/^[A-Za-z_$][\w$]*$/.test(marker)) {
		count += bundle.split('{' + marker + ':').length - 1 + bundle.split(',' + marker + ':').length - 1;
	}

	return count;
}

// Dependencies reached through a symlinked node_modules show up with their real
// path (`../../x/node_modules/pkg/...`). Treat them like in-tree ones.
function normalizeModules(modules) {
	const result = {};
	for (const [id, length] of Object.entries(modules)) {
		result[id.replace(/^(\0?)(?:\.\.\/)+.*?\/node_modules\//, '$1node_modules/')] = length;
	}

	return result;
}

function sum(modules) {
	return Object.values(modules).reduce((a, b) => a + b, 0);
}

const current = readJson(manifestPath);
if (!current) {
	console.error('Missing manifest: ' + manifestPath + ' (run `npm run build` first).');
	process.exit(1);
}

current.modules = normalizeModules(current.modules);

const bundle = fs.readFileSync(bundlePath, 'utf8');
const markers = readJson(path.join(baselineDir, 'markers.json'), []);

if (capture) {
	fs.writeFileSync(path.join(baselineDir, 'manifest.public.json'), JSON.stringify({
		totalRenderedLength: sum(current.modules),
		modules: current.modules,
	}, null, 1));

	console.log('Captured baseline: ' + Object.keys(current.modules).length + ' modules.');
	process.exit(0);
}

const baseline = readJson(path.join(baselineDir, 'manifest.public.json'));
if (!baseline) {
	console.error('No baseline found in scripts/baseline/.');
	process.exit(1);
}

const moves = readJson(path.join(baselineDir, 'moves.json'), {removed: [], addedPrefixes: []});

// Files that were moved after the baseline was captured: translate the
// baseline's module ids to their current location.
const renames = {};
for (const mapFile of moves.renameMaps || []) {
	const map = readJson(path.join(baselineDir, mapFile), {moves: {}});
	for (const [from, to] of Object.entries(map.moves)) renames[from] = to;
}

const renamePrefixes = moves.renamePrefixes || [];

function renamePrefix(id) {
	for (const [from, to] of renamePrefixes) {
		if (id === from || (from.endsWith('/') && id.startsWith(from))) return to + id.slice(from.length);
	}

	return id;
}

function renameModules(modules) {
	const result = {};
	for (const [id, length] of Object.entries(modules)) {
		const virtual = id.startsWith('\0') ? '\0' : '';
		const plain = virtual ? id.slice(1) : id;
		const moved = plain.startsWith('src/') ? renames[plain.slice(4)] : undefined;
		result[virtual + renamePrefix(moved === undefined ? plain : 'src/' + moved)] = length;
	}

	return result;
}

baseline.modules = renameModules(baseline.modules);
const currentModules = current.modules;
const failures = [];

for (const id of Object.keys(baseline.modules)) {
	if (!currentModules[id] && currentModules[id] !== 0 && !moves.removed.includes(id)) {
		failures.push('Module missing from build: ' + id);
	}
}

for (const id of Object.keys(currentModules)) {
	if (id in baseline.modules) continue;
	if (!moves.addedPrefixes.some(prefix => id.startsWith(prefix))) {
		failures.push('Unexpected new module: ' + id);
	}
}

const baselineTotal = sum(baseline.modules);
const currentTotal = sum(currentModules);
const deviation = Math.abs(currentTotal - baselineTotal) / baselineTotal;
if (deviation > tolerance) {
	failures.push('Total size deviates ' + (deviation * 100).toFixed(1) + '% (baseline ' + baselineTotal + ', current ' + currentTotal + ', tolerance ' + (tolerance * 100) + '%)');
}

for (const marker of markers) {
	const count = countMarker(bundle, marker);
	const expected = (moves.markerMinimums || {})[marker] ?? 1;
	if (count < expected) {
		failures.push('Marker "' + marker + '" occurs ' + count + ' times, expected at least ' + expected);
	}
}

if (failures.length > 0) {
	console.error('Manifest check FAILED:');
	for (const failure of failures) console.error(' - ' + failure);
	process.exit(1);
}

console.log('Manifest check passed: ' + Object.keys(currentModules).length + ' modules, ' + markers.length + ' markers, size deviation ' + (deviation * 100).toFixed(2) + '%.');
