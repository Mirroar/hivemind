/**
 * Where the sources, the build output and the local override files live.
 *
 * Every script that needs a path of the source tree reads it from here, so a
 * change of the repository layout only has to be made in this file.
 */

const path = require('path');

const root = path.join(__dirname, '..', '..');

/** Directories holding the sources of each package, relative to the repo root. */
const srcDirs = {
	core: 'packages/core/src',
	standard: 'packages/standard/src',
	bot: 'packages/bot/src',
};

/** Directories of the workspace packages, relative to the repo root. */
const packageDirs = {
	core: 'packages/core',
	standard: 'packages/standard',
	bot: 'packages/bot',
};

module.exports = {
	root,
	srcDirs,
	packageDirs,

	/** Entry point of the bundle, relative to the repo root. */
	entry: 'packages/bot/src/main.ts',

	/** Build output of the bot, relative to the repo root. */
	distDir: 'packages/bot/dist',

	/** Directory with the gitignored `*.local.ts` override files, relative to the repo root. */
	localFilesDir: 'packages/bot/src',

	/** Directory with the `*.local.example.ts` files, relative to the repo root. */
	examplesDir: 'packages/bot',

	/** Config for the isolated type check of core, relative to the repo root. */
	coreTsconfig: 'packages/core/tsconfig.json',

	/** Absolute directory of a package (where its `package.json` is). */
	packageDir: name => path.join(root, packageDirs[name]),

	/** Absolute directory of the compiled output (`dist`) of a library package (`core`, `standard`). */
	distDirOf: name => path.join(root, packageDirs[name], 'dist'),

	/** Absolute source directory of a package (`core`, `standard`, `bot`). */
	srcDir: name => path.join(root, srcDirs[name]),

	/** Source directories to scan for the whole public tree, relative to the repo root. */
	sourceRoots: () => [...new Set(Object.values(srcDirs))],
};
