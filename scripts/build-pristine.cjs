#!/usr/bin/env node

/**
 * Builds a copy of the public tree that contains no gitignored files (no
 * `src/warmind.local`, no `*.local.ts`, no local baselines) and runs the
 * manifest check against the public baseline.
 *
 * Usage: node scripts/build-pristine.cjs [--dir <path>] [--keep]
 *
 * The copy contains tracked and untracked-but-not-ignored files of the working
 * tree (so uncommitted work is verified), with `tsconfig.json` taken from HEAD
 * to drop local path mappings. `node_modules` is symlinked from this checkout.
 */

const {execFileSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const keep = args.includes('--keep');
const dirIndex = args.indexOf('--dir');
const baseDir = dirIndex >= 0 ? path.resolve(args[dirIndex + 1]) : path.join(os.tmpdir(), 'hivemind-pristine');

fs.rmSync(baseDir, {recursive: true, force: true});
fs.mkdirSync(baseDir, {recursive: true});

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024})
	.split('\0')
	.filter(Boolean);

let copied = 0;
for (const file of files) {
	const source = path.join(root, file);
	if (!fs.existsSync(source) || !fs.statSync(source).isFile()) continue;

	const target = path.join(baseDir, file);
	fs.mkdirSync(path.dirname(target), {recursive: true});
	fs.copyFileSync(source, target);
	copied++;
}

fs.writeFileSync(path.join(baseDir, 'tsconfig.json'), execFileSync('git', ['show', 'HEAD:tsconfig.json'], {cwd: root, encoding: 'utf8'}));
fs.symlinkSync(path.join(root, 'node_modules'), path.join(baseDir, 'node_modules'));

console.log('Copied ' + copied + ' files to ' + baseDir);

function run(command, commandArgs) {
	execFileSync(command, commandArgs, {cwd: baseDir, stdio: 'inherit'});
}

let ok = false;
try {
	run('npm', ['run', 'build']);
	run('node', ['scripts/check-manifest.cjs']);
	ok = true;
}
catch (error) {
	console.error('Pristine build FAILED: ' + error.message);
}
finally {
	if (!keep) fs.rmSync(baseDir, {recursive: true, force: true});
}

console.log(ok ? 'Pristine build PASS' : 'Pristine build FAIL');
process.exit(ok ? 0 : 1);
