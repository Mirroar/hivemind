#!/usr/bin/env node

/**
 * Checks the pure logic of the plugin resolver (`plugin/resolve.ts` of core).
 *
 * The module is transpiled in memory with the TypeScript compiler, so no
 * game globals or build are required.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const layout = require('./lib/layout.cjs');

const file = path.join(layout.srcDir('core'), 'plugin', 'resolve.ts');
const source = fs.readFileSync(file, 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019}});
const moduleExports = {};
new Function('exports', 'require', outputText)(moduleExports, require);
const {resolvePlugins, mergeSettings, PHASES} = moduleExports;

let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('OK   ' + name);
}

const p = (name, extra = {}) => ({name, ...extra});
class P {}
class Q {}

check('phases are in tick order', () => {
	assert.deepStrictEqual(PHASES, ['start', 'init', 'beforeCreeps', 'creeps', 'afterCreeps', 'rooms', 'strategy', 'empire', 'visuals', 'end']);
});

check('processes keep plugin and declaration order within a phase', () => {
	const r = resolvePlugins([
		p('a', {processes: [{id: 'x', process: P, phase: 'rooms'}, {id: 'y', process: P, phase: 'rooms'}]}),
		p('b', {processes: [{id: 'z', process: P, phase: 'rooms'}]}),
	]);
	assert.deepStrictEqual(r.processes.rooms.map(s => s.id), ['x', 'y', 'z']);
	assert.deepStrictEqual(r.processes.rooms.map(s => s.plugin), ['a', 'a', 'b']);
});

check('process override keeps position, takes later spec and is reported', () => {
	const r = resolvePlugins([
		p('a', {processes: [{id: 'x', process: P, phase: 'rooms'}, {id: 'y', process: P, phase: 'rooms'}]}),
		p('b', {processes: [{id: 'x', process: Q, phase: 'rooms', interval: 7}]}),
	]);
	assert.deepStrictEqual(r.processes.rooms.map(s => s.id), ['x', 'y']);
	assert.strictEqual(r.processes.rooms[0].plugin, 'b');
	assert.strictEqual(r.processes.rooms[0].process, Q);
	assert.strictEqual(r.processes.rooms[0].interval, 7);
	assert.ok(r.overrides.some(o => o.startsWith('process:x')));
});

check('duplicate plugin names are rejected', () => {
	assert.throws(() => resolvePlugins([p('a'), p('a')]), /duplicate plugin name/);
});

check('dependencies must be installed earlier', () => {
	assert.throws(() => resolvePlugins([p('b', {dependsOn: ['a']}), p('a')]), /missing dependency/);
	assert.doesNotThrow(() => resolvePlugins([p('a'), p('b', {dependsOn: ['a']})]));
});

check('overriding a process in another phase is rejected', () => {
	assert.throws(() => resolvePlugins([
		p('a', {processes: [{id: 'x', process: P, phase: 'rooms'}]}),
		p('b', {processes: [{id: 'x', process: P, phase: 'empire'}]}),
	]), /phase mismatch/);
});

check('unknown phases and hook names are rejected', () => {
	assert.throws(() => resolvePlugins([p('a', {processes: [{id: 'x', process: P, phase: 'rooom'}]})]), /unknown phase "rooom" for process "x"/);
	assert.throws(() => resolvePlugins([p('a', {hooks: {beforeCreep: () => {}}})]), /unknown hook "beforeCreep" in plugin "a"/);
});

check('duplicate process ids within one plugin are rejected', () => {
	assert.throws(() => resolvePlugins([
		p('a', {processes: [{id: 'x', process: P, phase: 'rooms'}, {id: 'x', process: Q, phase: 'rooms'}]}),
	]), /duplicate process id "x" in plugin "a"/);
});

check('hooks are collected per hook name in plugin order', () => {
	const f1 = () => {};
	const f2 = () => {};
	const r = resolvePlugins([
		p('a', {hooks: {beforeCreeps: f1, onGlobalReset: f1}}),
		p('b', {hooks: {beforeCreeps: f2}}),
	]);
	assert.deepStrictEqual(r.hooks.beforeCreeps.map(h => h.plugin), ['a', 'b']);
	assert.deepStrictEqual(r.hooks.onGlobalReset.map(h => h.plugin), ['a']);
	assert.deepStrictEqual(r.hooks.onMemoryReparse, []);
	assert.deepStrictEqual(r.hooks.end, []);
});

check('roles: later plugin wins, listed once at the earlier position', () => {
	const a = () => 'a';
	const b = () => 'b';
	const c = () => 'c';
	const r = resolvePlugins([
		p('a', {creepRoles: {one: a, two: a}, spawnRoles: {s: a}}),
		p('b', {creepRoles: {one: b, three: c}, spawnRoles: {s: b}}),
	]);
	assert.deepStrictEqual(r.creepRoles.map(x => x.name), ['one', 'two', 'three']);
	assert.strictEqual(r.creepRoles[0].create(), 'b');
	assert.strictEqual(r.creepRoles[0].plugin, 'b');
	assert.strictEqual(r.spawnRoles.length, 1);
	assert.strictEqual(r.spawnRoles[0].create(), 'b');
	assert.ok(r.overrides.some(o => o.startsWith('creepRole:one')));
	assert.ok(r.overrides.some(o => o.startsWith('spawnRole:s')));
});

check('settings layers: later wins, null is kept, undefined layers are skipped', () => {
	assert.deepStrictEqual(mergeSettings([{a: 1, b: 2}, undefined, {b: null, c: 3}]), {a: 1, b: null, c: 3});
});

console.log('\nAll ' + checks + ' checks passed.');
