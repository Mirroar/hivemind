#!/usr/bin/env node

/**
 * Builds a copy of the public tree that contains no gitignored files (no
 * `packages/bot/src/warmind.local`, no `*.local.ts`, no local baselines) and runs the
 * manifest check against the public baseline.
 *
 * Usage: node scripts/build-pristine.cjs [--dir <path>] [--keep]
 *
 * The copy contains tracked and untracked-but-not-ignored files of the working
 * tree (so uncommitted work is verified). Local compiler options live in the
 * gitignored `tsconfig.local.json`, which is therefore not part of the copy.
 * The copy gets its own `node_modules` directory: every entry is symlinked from
 * this checkout, except the workspace links (`@hivemind-bot/*`,
 * `screeps-bot-hivemind`), which are created to point into the copy. Otherwise
 * the build would read the packages of this checkout.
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

const workspaceLinks = {
	'@hivemind-bot/core': 'packages/core',
	'@hivemind-bot/standard': 'packages/standard',
	'screeps-bot-hivemind': 'packages/bot',
};

fs.mkdirSync(path.join(baseDir, 'node_modules'));
for (const entry of fs.readdirSync(path.join(root, 'node_modules'))) {
	if (entry === '@hivemind-bot' || entry === 'screeps-bot-hivemind' || entry === '.cache') continue;
	fs.symlinkSync(path.join(root, 'node_modules', entry), path.join(baseDir, 'node_modules', entry));
}

fs.mkdirSync(path.join(baseDir, 'node_modules', '@hivemind-bot'));
for (const [name, target] of Object.entries(workspaceLinks)) {
	const link = path.join(baseDir, 'node_modules', name);
	fs.symlinkSync(path.relative(path.dirname(link), path.join(baseDir, target)), link);

	// The build must never see this checkout's packages.
	const real = fs.realpathSync(link);
	if (!real.startsWith(fs.realpathSync(baseDir) + path.sep)) {
		console.error('Pristine build FAILED: workspace link ' + name + ' resolves to ' + real);
		process.exit(1);
	}
}

console.log('Copied ' + copied + ' files to ' + baseDir);

function run(command, commandArgs) {
	execFileSync(command, commandArgs, {cwd: baseDir, stdio: 'inherit'});
}

let ok = false;
try {
	run('npm', ['run', 'build']);
	run('node', ['scripts/check-manifest.cjs']);
	run('node', ['scripts/check-packages.cjs']);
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
