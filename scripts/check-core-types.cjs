#!/usr/bin/env node

/**
 * Type-checks the core layer in isolation (`packages/core/tsconfig.json`).
 *
 * Catches what the import graph cannot see: core code using types or
 * properties that only a standard file declares globally. Fails if
 *  - a core file has a type error, or
 *  - the program had to pull in a non-core source file (a leaked import).
 *
 * Usage: node scripts/check-core-types.cjs
 */

const path = require('path');
const ts = require('typescript');
const {loadCoreFiles} = require('./lib/resolve-imports.cjs');
const layout = require('./lib/layout.cjs');

const {root} = layout;
const {files: coreFiles, problems} = loadCoreFiles();

const configPath = path.join(root, layout.coreTsconfig);
const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, {...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic => {
	throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
}});
const program = ts.createProgram(config.fileNames, config.options);
const rel = file => path.relative(root, file);

for (const sourceFile of program.getSourceFiles()) {
	const file = path.resolve(sourceFile.fileName);
	if (program.isSourceFileDefaultLibrary(sourceFile) || file.includes(path.sep + 'node_modules' + path.sep)) continue;
	if (!coreFiles.has(file)) problems.push('non-core file in the core program: ' + rel(file));
}

for (const file of coreFiles) {
	const sourceFile = program.getSourceFile(file);
	if (!sourceFile) {
		problems.push('core file missing from ' + layout.coreTsconfig + ': ' + rel(file));
		continue;
	}

	const diagnostics = [...program.getSyntacticDiagnostics(sourceFile), ...program.getSemanticDiagnostics(sourceFile)];
	for (const diagnostic of diagnostics) {
		const {line} = sourceFile.getLineAndCharacterOfPosition(diagnostic.start);
		problems.push(rel(file) + ':' + (line + 1) + ' TS' + diagnostic.code + ' ' + ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
	}
}

if (problems.length > 0) {
	console.error('Core type check FAILED (' + problems.length + ' problems):');
	for (const problem of problems) console.error(' - ' + problem);
	process.exit(1);
}

console.log('Core type check passed: ' + coreFiles.size + ' core files compile in isolation.');
