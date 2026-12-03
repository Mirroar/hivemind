#!/usr/bin/env node

/**
 * Release tooling for the lockstep-versioned packages.
 *
 *   node scripts/release.cjs version <semver>
 *       Sets the version of the root and all packages, points the dependencies
 *       between the packages at exactly that version and updates the lockfile.
 *       (`npm version -ws` is not used: it leaves the ranges between the
 *       packages stale.)
 *
 *   node scripts/release.cjs pack <outDir> [--dirty]
 *       Writes the three tarballs (core, standard, bot) to <outDir>. The bot is
 *       built from a pristine copy of the working tree (no gitignored files, so
 *       no `*.local.ts` of the developer ends up in the published bundle) and
 *       the tree must be clean. `--dirty` builds the bot in this checkout
 *       instead and exists only to prove that `verify` notices.
 *
 *   node scripts/release.cjs verify <outDir>
 *       Checks the tarballs written by `pack`: lockstep versions, provenance
 *       (pristine build of a clean tree, bundle unchanged since), contents, and
 *       that nothing private is inside.
 *
 * Publishing is done by hand, see RELEASING.md.
 */

const {execFileSync} = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const layout = require('./lib/layout.cjs');

const {root} = layout;
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, '\t') + '\n');
const run = (command, args, options = {}) => execFileSync(command, args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options});
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const packageNames = Object.keys(layout.packageDirs);
const manifestFile = name => path.join(layout.packageDir(name), 'package.json');
const privatePattern = /warmind|bad[-_ ]?apple|screeps-combat/i;

function fail(message) {
	console.error('Release FAILED: ' + message);
	process.exit(1);
}

function parseVersion(version) {
	const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
	if (!match) return null;
	return {numbers: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split('.') : []};
}

// Semver precedence: a prerelease is lower than its release, prerelease identifiers compare one by one
// (numeric ones numerically and lower than alphanumeric ones, a shorter list is lower).
function isGreater(a, b) {
	for (let index = 0; index < 3; index++) {
		if (a.numbers[index] !== b.numbers[index]) return a.numbers[index] > b.numbers[index];
	}

	if (a.pre.length === 0 || b.pre.length === 0) return a.pre.length === 0 && b.pre.length > 0;

	for (let index = 0; index < Math.min(a.pre.length, b.pre.length); index++) {
		const [x, y] = [a.pre[index], b.pre[index]];
		if (x === y) continue;
		const [xNumeric, yNumeric] = [/^\d+$/.test(x), /^\d+$/.test(y)];
		if (xNumeric && yNumeric) return Number(x) > Number(y);
		if (xNumeric !== yNumeric) return yNumeric;
		return x > y;
	}

	return a.pre.length > b.pre.length;
}

function tarballName(manifest) {
	return manifest.name.replace(/^@/, '').replace('/', '-') + '-' + manifest.version + '.tgz';
}

function version(newVersion) {
	const parsed = parseVersion(newVersion || '');
	if (!parsed) fail('"' + newVersion + '" is not a version (x.y.z or x.y.z-alpha.n)');

	const rootManifestFile = path.join(root, 'package.json');
	const manifests = packageNames.map(name => ({file: manifestFile(name), data: readJson(manifestFile(name))}));

	for (const {data} of manifests) {
		if (!isGreater(parsed, parseVersion(data.version))) fail(data.name + ' is already at ' + data.version);

		try {
			const published = run('npm', ['view', data.name, 'version']).trim();
			if (parseVersion(published) && !isGreater(parsed, parseVersion(published))) fail(data.name + ' ' + published + ' is already published');
		}
		catch {
			console.log('Note: could not look up ' + data.name + ' on the registry (not published yet, or offline).');
		}
	}

	const rootManifest = readJson(rootManifestFile);
	rootManifest.version = newVersion;
	writeJson(rootManifestFile, rootManifest);

	const ownNames = new Set(manifests.map(({data}) => data.name));
	for (const {file, data} of manifests) {
		data.version = newVersion;
		for (const field of ['dependencies', 'devDependencies']) {
			for (const dependency of Object.keys(data[field] || {})) {
				if (ownNames.has(dependency)) data[field][dependency] = newVersion;
			}
		}

		writeJson(file, data);
	}

	try {
		run('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund']);
	}
	catch (error) {
		fail('npm install --package-lock-only failed: ' + String(error.stderr || error.message).split('\n')[0]);
	}

	try {
		run('node', ['scripts/check-packages.cjs']);
	}
	catch (error) {
		fail('check-packages failed after the version change:\n' + error.stderr);
	}

	console.log('Version set to ' + newVersion + ' in ' + (manifests.length + 1) + ' manifests and the lockfile.');
}

function pack(outDir, dirty) {
	if (!outDir) fail('usage: release.cjs pack <outDir> [--dirty]');

	const status = run('git', ['status', '--porcelain']).trim();
	if (status && !dirty) fail('the working tree is not clean (commit or stash first):\n' + status);

	outDir = path.resolve(outDir);
	fs.rmSync(outDir, {recursive: true, force: true});
	fs.mkdirSync(outDir, {recursive: true});

	console.log('Packing core and standard ...');
	run('node', ['scripts/build-packages.cjs']);
	for (const name of ['core', 'standard']) {
		run('npm', ['pack', '--pack-destination', outDir], {cwd: layout.packageDir(name)});
	}

	let botDir = layout.packageDir('bot');
	if (dirty) {
		console.log('Building the bot in this checkout (--dirty: local files are bundled!) ...');
		run('npm', ['run', 'build']);
	}
	else {
		console.log('Building the bot from a pristine copy ...');
		const pristine = path.join(os.tmpdir(), 'hivemind-release-pristine');
		try {
			run('node', ['scripts/build-pristine.cjs', '--dir', pristine, '--keep']);
		}
		catch (error) {
			fail('the pristine build failed:\n' + String(error.stdout || '').split('\n').slice(-15).join('\n'));
		}

		botDir = path.join(pristine, layout.packageDirs.bot);
	}

	run('npm', ['pack', '--pack-destination', outDir], {cwd: botDir});

	const botManifest = readJson(manifestFile('bot'));
	const botTarball = path.join(outDir, tarballName(botManifest));
	const extracted = fs.mkdtempSync(path.join(os.tmpdir(), 'hivemind-release-bot-'));
	run('tar', ['-xzf', botTarball, '-C', extracted]);
	const botBundleHash = sha256(path.join(extracted, 'package', 'dist', 'main.js'));
	fs.rmSync(extracted, {recursive: true, force: true});

	writeJson(path.join(outDir, 'release-info.json'), {
		version: botManifest.version,
		mode: dirty ? 'dirty' : 'pristine',
		gitHead: run('git', ['rev-parse', 'HEAD']).trim(),
		botBundleSha256: botBundleHash,
	});

	for (const file of fs.readdirSync(outDir).filter(file => file.endsWith('.tgz')).sort()) {
		console.log(file + '  ' + (fs.statSync(path.join(outDir, file)).size / 1024).toFixed(0) + ' kB  sha256 ' + sha256(path.join(outDir, file)));
	}
}

function listTarball(file) {
	return run('tar', ['-tzf', file]).split('\n').filter(Boolean).map(entry => entry.replace(/^package\//, '')).filter(entry => entry && !entry.endsWith('/'));
}

function verify(outDir) {
	if (!outDir) fail('usage: release.cjs verify <outDir>');

	outDir = path.resolve(outDir);
	const problems = [];
	const info = readJson(path.join(outDir, 'release-info.json'));
	const manifests = Object.fromEntries(packageNames.map(name => [name, readJson(manifestFile(name))]));

	if (info.mode !== 'pristine') problems.push('the bot was built with mode "' + info.mode + '", not from a pristine copy');
	if (info.gitHead !== run('git', ['rev-parse', 'HEAD']).trim()) problems.push('the tarballs were packed at ' + info.gitHead + ', HEAD has moved');
	if (new Set(Object.values(manifests).map(manifest => manifest.version)).size > 1) problems.push('versions of the packages differ');

	const docs = ['README.md', 'LICENSE', 'CHANGELOG.md'];
	const libraryAllowed = /^(dist\/.+\.(js|d\.ts)|package\.json|README\.md|LICENSE|CHANGELOG\.md)$/;
	const botAllowed = new Set(['dist/main.js', 'package.json', ...docs]);

	for (const name of packageNames) {
		const manifest = manifests[name];
		const file = path.join(outDir, tarballName(manifest));
		if (!fs.existsSync(file)) {
			problems.push(path.basename(file) + ' is missing');
			continue;
		}

		const entries = listTarball(file);
		for (const entry of entries) {
			if (!(name === 'bot' ? botAllowed.has(entry) : libraryAllowed.test(entry))) problems.push(path.basename(file) + ': unexpected file ' + entry);
		}

		for (const entry of ['package.json', ...docs, name === 'bot' ? 'dist/main.js' : 'dist/' + (name === 'core' ? 'index.js' : 'globals.js')]) {
			if (!entries.includes(entry)) problems.push(path.basename(file) + ': missing ' + entry);
		}

		const extracted = fs.mkdtempSync(path.join(os.tmpdir(), 'hivemind-release-verify-'));
		run('tar', ['-xzf', file, '-C', extracted]);
		const packed = readJson(path.join(extracted, 'package', 'package.json'));
		if (packed.version !== info.version) problems.push(path.basename(file) + ': version ' + packed.version + ' differs from ' + info.version);
		for (const dependency of Object.keys(packed.dependencies || {})) {
			if (dependency.startsWith('@hivemind-bot/') && packed.dependencies[dependency] !== info.version) problems.push(path.basename(file) + ': ' + dependency + ' is "' + packed.dependencies[dependency] + '", expected exactly ' + info.version);
		}

		if (name === 'bot') {
			if (packed.dependencies && Object.keys(packed.dependencies).length > 0) problems.push(path.basename(file) + ': the bundled bot must not have runtime dependencies');
			if (sha256(path.join(extracted, 'package', 'dist', 'main.js')) !== info.botBundleSha256) problems.push(path.basename(file) + ': the bundle changed after it was packed');
		}

		for (const entry of entries.filter(entry => /\.(js|ts|json)$/.test(entry))) {
			const text = fs.readFileSync(path.join(extracted, 'package', entry), 'utf8');
			const match = privatePattern.exec(text);
			if (match) problems.push(path.basename(file) + ': ' + entry + ' mentions "' + match[0] + '"');
		}

		fs.rmSync(extracted, {recursive: true, force: true});
	}

	if (problems.length > 0) {
		console.error('Release verification FAILED (' + problems.length + ' problems):');
		for (const problem of problems) console.error(' - ' + problem);
		process.exit(1);
	}

	console.log('Release verification passed: ' + packageNames.length + ' tarballs, version ' + info.version + ', ' + info.mode + ' build of ' + info.gitHead.slice(0, 8) + '.');
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'version') version(rest[0]);
else if (command === 'pack') pack(rest.find(argument => !argument.startsWith('--')), rest.includes('--dirty'));
else if (command === 'verify') verify(rest[0]);
else fail('usage: release.cjs version <semver> | pack <outDir> [--dirty] | verify <outDir>');
