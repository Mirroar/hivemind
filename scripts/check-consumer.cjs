#!/usr/bin/env node

/**
 * Builds a small bot against the packed packages, the way a third-party bot
 * (or the private bot) consumes them, and compares the result with the bundle
 * of this repository.
 *
 *  1. `build:packages`, then `npm pack` of core and standard into a scratch dir
 *     (or, with `--registry`, the published versions are installed instead),
 *  2. a scratch project (`scripts/consumer-fixture`) installs them. There are no
 *     `paths` or aliases: everything resolves through `node_modules`, the
 *     `exports` and the `typesVersions` of the packages,
 *  3. the fixture bot (`createBot([...standardPlugins, examplePlugin])`) is
 *     built with rollup + rpt2 (type-checked against the compiled `.d.ts`),
 *  4. the bundle is compared with `packages/bot/dist` of this repository
 *     (run `npm run build` first): every module of core and standard must be
 *     there, nothing else of them, the same third-party modules, and all
 *     marker strings,
 *  5. negative control: without the `reference path` lines of the entry
 *     declarations the fixture must fail to build.
 *
 * Usage: node scripts/check-consumer.cjs [--registry] [--keep]
 */

const {execFileSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const layout = require('./lib/layout.cjs');

const {root} = layout;
const args = process.argv.slice(2);
const registry = args.includes('--registry');
const keep = args.includes('--keep');
const problems = [];

const scratch = path.join(os.tmpdir(), 'hivemind-consumer');
const tarballs = path.join(scratch, 'tarballs');
const project = path.join(scratch, 'project');
const fixture = path.join(__dirname, 'consumer-fixture');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const run = (command, commandArgs, options = {}) => execFileSync(command, commandArgs, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options});

function fail(message, output) {
	console.error('Consumer check FAILED: ' + message);
	if (output) console.error(output.split('\n').slice(0, 40).join('\n'));
	process.exit(1);
}

const referenceManifestFile = path.join(root, layout.distDir, 'manifest.json');
if (!fs.existsSync(referenceManifestFile)) fail(layout.distDir + '/manifest.json is missing, run npm run build first');

fs.rmSync(scratch, {recursive: true, force: true});
fs.mkdirSync(tarballs, {recursive: true});
fs.mkdirSync(project, {recursive: true});

// 1. Packages.
const manifests = {core: readJson(path.join(layout.packageDir('core'), 'package.json')), standard: readJson(path.join(layout.packageDir('standard'), 'package.json'))};
const dependencies = {};
if (registry) {
	for (const name of ['core', 'standard']) dependencies[manifests[name].name] = manifests[name].version;
}
else {
	console.log('Packing core and standard ...');
	for (const name of ['core', 'standard']) {
		const output = run('npm', ['pack', '--json', '--pack-destination', tarballs], {cwd: layout.packageDir(name)});
		const [{filename}] = JSON.parse(output.slice(output.lastIndexOf('\n[') + 1));
		// npm 8 reports `@scope/name-1.0.0.tgz`, the file is `scope-name-1.0.0.tgz`.
		dependencies[manifests[name].name] = 'file:' + path.join(tarballs, filename.replace(/^@/, '').replace('/', '-'));
	}
}

// 2. Scratch project.
for (const file of ['package.json', 'tsconfig.json', 'rollup.config.js']) fs.copyFileSync(path.join(fixture, file), path.join(project, file));
fs.cpSync(path.join(fixture, 'src'), path.join(project, 'src'), {recursive: true});
fs.copyFileSync(path.join(__dirname, 'rollup-plugin-manifest.js'), path.join(project, 'rollup-plugin-manifest.js'));
const projectManifest = readJson(path.join(project, 'package.json'));
projectManifest.dependencies = dependencies;
fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify(projectManifest, null, 2));

console.log('Installing ...');
try {
	run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts'], {cwd: project});
}
catch (error) {
	fail('npm install failed', String(error.stderr || error.message));
}

// The build tools come from this checkout, like in build-pristine.cjs.
const installed = new Set(fs.readdirSync(path.join(project, 'node_modules')));
for (const entry of fs.readdirSync(path.join(root, 'node_modules'))) {
	if (entry.startsWith('.') || installed.has(entry) || entry === '@hivemind-bot' || entry === 'screeps-bot-hivemind') continue;
	fs.symlinkSync(path.join(root, 'node_modules', entry), path.join(project, 'node_modules', entry));
}

// 3. Build.
const rollup = require.resolve('rollup/dist/bin/rollup');
function build() {
	return run(process.execPath, [rollup, '-c'], {cwd: project});
}

console.log('Building the fixture bot ...');
let output;
try {
	output = build();
}
catch (error) {
	fail('the fixture bot does not build against the packed packages', String(error.stderr || '') + String(error.stdout || ''));
}

// 4. Compare with this repository's bundle.
const bundle = fs.readFileSync(path.join(project, 'dist', 'main.js'), 'utf8');
const consumerModules = readJson(path.join(project, 'dist', 'manifest.json')).modules;
const referenceModules = readJson(referenceManifestFile).modules;
const packageNamesToDirs = {'@hivemind-bot/core': 'core', '@hivemind-bot/standard': 'standard'};

/** Maps a module id of the consumer bundle to the id the same module has in this repository. */
function toRepoId(id) {
	const match = /^(\0?)node_modules\/(@hivemind-bot\/(?:core|standard))\/dist\/(.+)\.js$/.exec(id);
	if (!match) return id;
	return match[1] + 'packages/' + packageNamesToDirs[match[2]] + '/src/' + match[3] + '.ts';
}

const own = id => /^packages\/(core|standard)\/src\//.test(id.replace(/^\0/, ''));
const thirdParty = id => id.replace(/^\0/, '').startsWith('node_modules/');

const fromRepo = new Set(Object.keys(referenceModules).filter(own));
const fromConsumer = new Set(Object.keys(consumerModules).map(toRepoId).filter(own));
for (const id of fromRepo) if (!fromConsumer.has(id)) problems.push('missing from the consumer bundle: ' + id);
for (const id of fromConsumer) if (!fromRepo.has(id)) problems.push('only in the consumer bundle: ' + id);

// Fixture modules and the compiler helpers of the typescript plugin are the only other modules.
const referenceThirdParty = new Set(Object.keys(referenceModules).filter(thirdParty));
for (const id of Object.keys(consumerModules)) {
	if (own(toRepoId(id)) || id.startsWith('src/')) continue;
	if (thirdParty(id) && !referenceThirdParty.has(id)) problems.push('unexpected third-party module: ' + id);
}
for (const id of referenceThirdParty) if (!(id in consumerModules)) problems.push('third-party module missing from the consumer bundle: ' + id);

function countMarker(text, marker) {
	let count = text.split('"' + marker + '"').length - 1 + text.split('\'' + marker + '\'').length - 1;
	if (/^[A-Za-z_$][\w$]*$/.test(marker)) count += text.split('{' + marker + ':').length - 1 + text.split(',' + marker + ':').length - 1;
	return count;
}

const markers = readJson(path.join(__dirname, 'baseline', 'markers.json'));
const moves = readJson(path.join(__dirname, 'baseline', 'moves.json'));
for (const marker of [...markers, 'consumer-fixture', 'consumer-fixture.process']) {
	const expected = (moves.markerMinimums || {})[marker] ?? 1;
	if (countMarker(bundle, marker) < expected) problems.push('marker "' + marker + '" missing from the consumer bundle');
}

// 5. Negative control: the declarations must really be what is type-checked.
// Without the `reference path` lines of the entry declarations the ambient
// declarations (Screeps API, settings, ...) are not loaded and the build must fail.
const entryDeclarations = [
	['core', 'index.d.ts'],
	['standard', 'globals.d.ts'],
	['standard', 'standard-plugins/index.d.ts'],
].map(([name, file]) => path.join(project, 'node_modules', '@hivemind-bot', name, 'dist', file));
const originals = entryDeclarations.map(file => fs.readFileSync(file, 'utf8'));
for (const [index, file] of entryDeclarations.entries()) fs.writeFileSync(file, originals[index].replace(/^\/\/\/ <reference path=.*$/gm, ''));
fs.rmSync(path.join(project, 'node_modules', '.cache'), {recursive: true, force: true});
let brokenBuildPassed = false;
try {
	build();
	brokenBuildPassed = true;
}
catch {
	// Expected.
}

for (const [index, file] of entryDeclarations.entries()) fs.writeFileSync(file, originals[index]);
if (brokenBuildPassed) problems.push('negative control: the fixture still builds without the ambient declaration references, so the build is not type-checking against the packages');

if (!keep) fs.rmSync(scratch, {recursive: true, force: true});

if (problems.length > 0) {
	console.error('Consumer check FAILED (' + problems.length + ' problems):');
	for (const problem of problems.slice(0, 60)) console.error(' - ' + problem);
	process.exit(1);
}

console.log('Consumer check passed: ' + fromConsumer.size + ' modules of core and standard, ' + markers.length + ' markers' + (registry ? ' (registry versions)' : ' (packed tarballs)') + '.');
