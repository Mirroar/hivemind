#!/usr/bin/env node

/**
 * Rewrites module specifiers to their final form after files moved between
 * packages.
 *
 * Every specifier is resolved from its importer's *old* location (legacy
 * `baseUrl: ./src` style, relative, or already final `@hivemind-bot/...`), the
 * target's *new* location is looked up in the move map, and the specifier is
 * rewritten to
 *  - `@hivemind-bot/<package>/<path>` if the target is in a package (core or
 *    standard) other than the importer's, or
 *  - a relative path between the new locations otherwise.
 * Files are edited by text position, so formatting is preserved. The script is
 * idempotent.
 *
 * Usage:
 *   node scripts/codemod-imports.cjs --map <moves.json> --root <dir|file> [--root ...]
 *     [--exclude <path part> ...] [--src src] [--moved] [--write]
 *
 * With --moved the files were already moved (git mv) according to the map;
 * they are then given at their new location.
 *
 * Move map: {"moves": {"<old path below src>": "<new path below src>"},
 *            "packages": ["core", "standard"]}
 * Without --write only a summary is printed. Exits with 1 if a specifier looks
 * like a project file but cannot be resolved.
 */

const fs = require('fs');
const path = require('path');
const {SCOPE, listFiles, scanSpecifiers, createResolver} = require('./lib/resolve-imports.cjs');

function toPosix(file) {
	return file.split(path.sep).join('/');
}

function stripExtension(file) {
	return file.replace(/\.d\.ts$/, '').replace(/\.ts$/, '');
}

/**
 * Computes the rewritten files.
 *
 * @param {object} options
 *   - srcRoot: absolute path of `src`.
 *   - files: absolute paths of files to rewrite.
 *   - moves: map of old to new path below srcRoot (posix).
 *   - packages: names of directories below srcRoot that are packages.
 *
 * @return {{edits: Map<string, string>, count: number, errors: string[]}}
 */
function rewriteFiles({srcRoot, files, moves = {}, packages = ['core', 'standard'], moved = false}) {
	const relOf = file => toPosix(path.relative(srcRoot, file));
	const newPathOf = rel => moves[rel] || rel;
	const reversed = {};
	for (const [from, to] of Object.entries(moves)) reversed[to] = from;

	// If the files were already moved, specifiers still have to be resolved as
	// if they were in their old location.
	const isFile = file => fs.existsSync(file) && fs.statSync(file).isFile();
	const resolve = createResolver({
		srcRoot,
		baseUrl: true,
		exists: moved ? file => isFile(path.join(srcRoot, newPathOf(relOf(file)))) : isFile,
	});
	const edits = new Map();
	const errors = [];
	let count = 0;
	const packageOf = newRel => {
		const first = newRel.split('/')[0];
		if (packages.includes(first)) return first;

		// Other directories (like a private overlay) form a package each; files
		// directly in src belong to the entry point.
		return newRel.includes('/') ? first : '';
	};

	for (const file of files) {
		const text = fs.readFileSync(file, 'utf8');
		const oldRel = moved ? (reversed[relOf(file)] || relOf(file)) : relOf(file);
		const importerNew = newPathOf(oldRel);
		const oldFile = path.join(srcRoot, oldRel);
		const importerPackage = packageOf(importerNew);
		const replacements = [];

		for (const {spec, start, end} of scanSpecifiers(file, text)) {
			const resolved = resolve(oldFile, spec);
			if (resolved === null) {
				const first = spec.split('/')[0];
				const looksLocal = spec.startsWith('.') || fs.existsSync(path.join(srcRoot, first)) || fs.existsSync(path.join(srcRoot, first + '.ts'));
				if (looksLocal) errors.push(oldRel + ': cannot resolve "' + spec + '"');
				continue;
			}

			const targetOld = typeof resolved === 'object' ? relOf(resolved.local) : relOf(resolved);
			const targetNew = newPathOf(targetOld);
			const targetPackage = packageOf(targetNew);
			let result;

			if (targetPackage !== importerPackage && packages.includes(targetPackage)) {
				const inside = stripExtension(targetNew.slice(targetPackage.length + 1));
				result = inside === 'index' ? SCOPE + '/' + targetPackage : SCOPE + '/' + targetPackage + '/' + inside.replace(/\/index$/, '');
			}
			else {
				const target = stripExtension(targetNew).replace(/\/index$/, '');
				const from = path.posix.dirname(importerNew);
				result = path.posix.relative(from, target) || '.';
				if (!result.startsWith('.')) result = './' + result;
			}

			if (result !== spec) replacements.push({start, end, result});
		}

		if (replacements.length === 0) continue;

		let output = text;
		for (const {start, end, result} of replacements.sort((a, b) => b.start - a.start)) {
			output = output.slice(0, start) + result + output.slice(end);
		}

		edits.set(file, output);
		count += replacements.length;
	}

	return {edits, count, errors};
}

function main() {
	const args = process.argv.slice(2);
	const values = name => args.flatMap((arg, index) => (arg === '--' + name ? [args[index + 1]] : []));
	const mapFile = values('map')[0];
	const roots = values('root');
	const excludes = values('exclude');
	const write = args.includes('--write');
	const moved = args.includes('--moved');
	const repoRoot = path.join(__dirname, '..');
	const srcRoot = path.resolve(repoRoot, values('src')[0] || 'src');

	if (!mapFile || roots.length === 0) {
		console.error('Usage: codemod-imports.cjs --map <moves.json> --root <dir|file> [--root ...] [--exclude <part>] [--write]');
		process.exit(2);
	}

	const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
	const files = [];
	for (const root of roots) {
		const target = path.resolve(repoRoot, root);
		if (fs.statSync(target).isDirectory()) files.push(...listFiles(target));
		else files.push(target);
	}

	const selected = [...new Set(files)].filter(file => !excludes.some(part => toPosix(file).includes(part)));
	const {edits, count, errors} = rewriteFiles({srcRoot, files: selected, moves: map.moves, packages: map.packages, moved});

	if (errors.length > 0) {
		console.error('Unresolved specifiers:');
		for (const error of errors) console.error(' - ' + error);
		process.exit(1);
	}

	if (write) for (const [file, output] of edits) fs.writeFileSync(file, output);
	console.log((write ? 'Rewrote ' : 'Would rewrite ') + count + ' specifiers in ' + edits.size + ' of ' + selected.length + ' files.');
}

module.exports = {rewriteFiles};

if (require.main === module) main();
