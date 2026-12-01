#!/usr/bin/env node

/**
 * Self-test for `scripts/codemod-imports.cjs` using a small fixture tree.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {rewriteFiles} = require('./codemod-imports.cjs');
const {listFiles} = require('./lib/resolve-imports.cjs');

let tmp;
let src;

function write(rel, content) {
	fs.mkdirSync(path.dirname(path.join(src, rel)), {recursive: true});
	fs.writeFileSync(path.join(src, rel), content);
}

function read(rel) {
	return fs.readFileSync(path.join(src, rel), 'utf8');
}

function buildFixture() {
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codemod-'));
	src = path.join(tmp, 'src');
	write('hivemind.ts', 'export default {};\n');
	write('utils/cache.ts', 'import hivemind from \'hivemind\';\nexport default hivemind;\n');
	write('utils/map.ts', 'import cache from \'utils/cache\';\nimport {x} from \'./store\';\nexport {x, cache};\n');
	write('utils/store.ts', 'export const x = 1;\n');
	write('role/guard.ts', [
		'import hivemind from \'hivemind\';',
		'import type {x} from \'utils/store\';',
		'import {x as y} from \'../utils/store\';',
		'import _ from \'lodash\';',
		'import combat from \'@screeps-combat/core\';',
		'import local from \'settings.local\';',
		'export type T = import(\'utils/map\').Foo;',
		'export const lazy = async () => import(\'utils/cache\');',
		'export {hivemind, y, _, combat, local};',
		'',
	].join('\n'));
	write('plugin/index.ts', 'export const a = 1;\n');
	write('main.ts', 'import {a} from \'plugin\';\nimport g from \'role/guard\';\nexport {a, g};\n');
	write('warmind.local/own.ts', 'import hivemind from \'hivemind\';\nimport g from \'warmind.local/other\';\nexport {hivemind, g};\n');
	write('warmind.local/other.ts', 'export default 1;\n');
	write('settings.local.ts', 'export default {};\n');

}

const moves = {
	'hivemind.ts': 'core/hivemind.ts',
	'utils/cache.ts': 'core/utils/cache.ts',
	'plugin/index.ts': 'core/plugin/index.ts',
	'utils/map.ts': 'standard/utils/map.ts',
	'utils/store.ts': 'standard/utils/store.ts',
	'role/guard.ts': 'standard/role/guard.ts',
};

function moveFiles() {
	for (const [from, to] of Object.entries(moves)) {
		fs.mkdirSync(path.dirname(path.join(src, to)), {recursive: true});
		fs.renameSync(path.join(src, from), path.join(src, to));
	}
}

let count;

// Variant 1: rewrite first, then move the files.
buildFixture();
{
	const result = rewriteFiles({srcRoot: src, files: listFiles(src), moves});
	assert.deepStrictEqual(result.errors, []);
	for (const [file, output] of result.edits) fs.writeFileSync(file, output);
	count = result.count;
	moveFiles();
}

assert.strictEqual(read('core/utils/cache.ts'), 'import hivemind from \'../hivemind\';\nexport default hivemind;\n');
assert.strictEqual(read('standard/utils/map.ts'), 'import cache from \'@hivemind-bot/core/utils/cache\';\nimport {x} from \'./store\';\nexport {x, cache};\n');
assert.strictEqual(read('standard/role/guard.ts'), [
	'import hivemind from \'@hivemind-bot/core/hivemind\';',
	'import type {x} from \'../utils/store\';',
	'import {x as y} from \'../utils/store\';',
	'import _ from \'lodash\';',
	'import combat from \'@screeps-combat/core\';',
	'import local from \'../../settings.local\';',
	'export type T = import(\'../utils/map\').Foo;',
	'export const lazy = async () => import(\'@hivemind-bot/core/utils/cache\');',
	'export {hivemind, y, _, combat, local};',
	'',
].join('\n'));
assert.strictEqual(read('main.ts'), 'import {a} from \'@hivemind-bot/core/plugin\';\nimport g from \'@hivemind-bot/standard/role/guard\';\nexport {a, g};\n');
assert.strictEqual(read('warmind.local/own.ts'), 'import hivemind from \'@hivemind-bot/core/hivemind\';\nimport g from \'./other\';\nexport {hivemind, g};\n');
assert.ok(count >= 10, 'expected at least 10 rewrites, got ' + count);


// Variant 2: files were already moved (git mv), then rewrite.
fs.rmSync(tmp, {recursive: true, force: true});
buildFixture();
moveFiles();
{
	const movedResult = rewriteFiles({srcRoot: src, files: listFiles(src), moves, moved: true});
	assert.deepStrictEqual(movedResult.errors, []);
	for (const [file, output] of movedResult.edits) fs.writeFileSync(file, output);
	assert.strictEqual(movedResult.count, count);
}

assert.strictEqual(read('core/utils/cache.ts'), 'import hivemind from \'../hivemind\';\nexport default hivemind;\n');
assert.strictEqual(read('standard/utils/map.ts'), 'import cache from \'@hivemind-bot/core/utils/cache\';\nimport {x} from \'./store\';\nexport {x, cache};\n');
assert.strictEqual(read('standard/role/guard.ts'), [
	'import hivemind from \'@hivemind-bot/core/hivemind\';',
	'import type {x} from \'../utils/store\';',
	'import {x as y} from \'../utils/store\';',
	'import _ from \'lodash\';',
	'import combat from \'@screeps-combat/core\';',
	'import local from \'../../settings.local\';',
	'export type T = import(\'../utils/map\').Foo;',
	'export const lazy = async () => import(\'@hivemind-bot/core/utils/cache\');',
	'export {hivemind, y, _, combat, local};',
	'',
].join('\n'));
assert.strictEqual(read('main.ts'), 'import {a} from \'@hivemind-bot/core/plugin\';\nimport g from \'@hivemind-bot/standard/role/guard\';\nexport {a, g};\n');
assert.strictEqual(read('warmind.local/own.ts'), 'import hivemind from \'@hivemind-bot/core/hivemind\';\nimport g from \'./other\';\nexport {hivemind, g};\n');
assert.ok(count >= 10, 'expected at least 10 rewrites, got ' + count);

// Running again with the new layout must not change anything.
const second = rewriteFiles({srcRoot: src, files: listFiles(src), moves: {}});
assert.deepStrictEqual(second.errors, []);
assert.strictEqual(second.edits.size, 0, 'codemod is not idempotent: ' + [...second.edits.keys()].join(', '));

// Unresolvable project specifiers are reported.
write('standard/broken.ts', 'import x from \'some-package/missing\';\nexport default x;\n');
const broken = rewriteFiles({srcRoot: src, files: [path.join(src, 'standard/broken.ts')], moves: {}});
assert.strictEqual(broken.errors.length, 0, 'unknown packages are ignored');
write('standard/broken2.ts', 'import x from \'./missing\';\nexport default x;\n');
const broken2 = rewriteFiles({srcRoot: src, files: [path.join(src, 'standard/broken2.ts')], moves: {}});
assert.strictEqual(broken2.errors.length, 1);

fs.rmSync(tmp, {recursive: true, force: true});
console.log('OK   codemod rewrites imports, is idempotent and reports unresolved relative imports (' + count + ' rewrites)');
