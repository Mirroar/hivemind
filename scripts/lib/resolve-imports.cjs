/**
 * Shared helpers for scripts that analyse or rewrite module specifiers:
 * finding source files, scanning them for specifiers and resolving specifiers
 * to files, both for the legacy `baseUrl: ./src` style and for the final
 * `@hivemind-bot/<package>/...` style.
 */

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const SCOPE = '@hivemind-bot';

/**
 * Lists `.ts` files below a directory, skipping the given directory names.
 */
function listFiles(dir, skipDirs = []) {
	const result = [];
	(function walk(current) {
		for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
			const full = path.join(current, entry.name);
			if (entry.isDirectory()) {
				if (entry.name === 'node_modules' || skipDirs.includes(entry.name)) continue;
				walk(full);
			}
			else if (/\.ts$/.test(entry.name)) {
				result.push(full);
			}
		}
	})(dir);
	return result.sort();
}

/**
 * Finds all module specifiers of a source text.
 *
 * @return {Array<{spec: string, start: number, end: number, typeOnly: boolean}>}
 *   `start`/`end` delimit the specifier text (without quotes).
 */
function scanSpecifiers(fileName, text) {
	const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2017, true);
	const found = [];

	function add(literal, typeOnly) {
		if (!literal || !ts.isStringLiteral(literal)) return;
		found.push({spec: literal.text, start: literal.getStart(sf) + 1, end: literal.getEnd() - 1, typeOnly});
	}

	function visit(node) {
		if (ts.isImportDeclaration(node)) {
			add(node.moduleSpecifier, Boolean(node.importClause && node.importClause.isTypeOnly));
		}
		else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
			add(node.moduleSpecifier, node.isTypeOnly);
		}
		else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			add(node.moduleReference.expression, false);
		}
		else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length > 0) {
			add(node.arguments[0], false);
		}
		else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
			add(node.argument.literal, true);
		}

		ts.forEachChild(node, visit);
	}

	visit(sf);
	return found;
}

/**
 * Creates a resolver for specifiers.
 *
 * @param {object} options
 *   - srcRoot: absolute path of `src`.
 *   - baseUrl: true to resolve legacy absolute-style specifiers relative to srcRoot.
 *   - exists: optional function(file) => boolean (defaults to fs).
 *
 * `resolve(fromFile, spec)` returns an absolute file path, `{local: path}` for
 * the gitignored `*.local` files (which may not exist), or `null` for packages
 * and anything else that is not part of the tree.
 */
function createResolver({srcRoot, baseUrl, exists = file => fs.existsSync(file) && fs.statSync(file).isFile()}) {
	function candidates(base) {
		return [base + '.ts', path.join(base, 'index.ts'), base + '.d.ts', base];
	}

	function firstExisting(base) {
		return candidates(base).find(candidate => exists(candidate)) || null;
	}

	return function resolve(fromFile, spec) {
		let base;
		if (spec.startsWith('.')) {
			base = path.resolve(path.dirname(fromFile), spec);
		}
		else if (spec === SCOPE + '/core') {
			base = path.join(srcRoot, 'core', 'index');
		}
		else if (spec.startsWith(SCOPE + '/core/')) {
			base = path.join(srcRoot, 'core', spec.slice((SCOPE + '/core/').length));
		}
		else if (spec.startsWith(SCOPE + '/standard/')) {
			base = path.join(srcRoot, 'standard', spec.slice((SCOPE + '/standard/').length));
		}
		else if (baseUrl) {
			base = path.join(srcRoot, spec);
		}
		else {
			return null;
		}

		const found = firstExisting(base);
		if (found) return found;
		if (/\.local$/.test(spec)) return {local: base + '.ts'};
		return null;
	};
}

/**
 * Determines the files of the core layer.
 *
 * Before the split into `src/core` and `src/standard` this is the list in
 * `scripts/layers.json`; afterwards it is everything below `src/core`.
 *
 * @return {{split: boolean, files: Set<string>, problems: string[]}}
 */
function loadCoreFiles(root) {
	const srcRoot = path.join(root, 'src');
	const split = fs.existsSync(path.join(srcRoot, 'core'));
	const problems = [];
	const files = new Set();

	if (split) {
		for (const file of listFiles(path.join(srcRoot, 'core'))) files.add(file);
		return {split, files, problems};
	}

	const layers = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'layers.json'), 'utf8'));
	for (const entry of layers.core) {
		const target = path.join(srcRoot, entry);
		if (entry.endsWith('/')) {
			if (!fs.existsSync(target)) problems.push('layers.json: missing directory ' + entry);
			else for (const file of listFiles(target)) files.add(file);
		}
		else if (fs.existsSync(target)) {
			files.add(target);
		}
		else {
			problems.push('layers.json: missing file ' + entry);
		}
	}

	return {split, files, problems};
}

module.exports = {SCOPE, listFiles, scanSpecifiers, createResolver, loadCoreFiles};
