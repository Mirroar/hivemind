/**
 * Dependency rules of the repository. Run with `npm run check:deps`.
 *
 * Layers: `bot (packages/bot/src/main.ts) -> standard -> core`. Cycles inside a package
 * are known and tolerated; a cycle across packages would need an edge from
 * core to standard, which `core-not-to-standard` already forbids.
 */
module.exports = {
	forbidden: [
		{
			name: 'core-not-to-standard',
			comment: 'The kernel must not know about the standard bot, not even for types.',
			severity: 'error',
			from: {path: '^packages/core/src/'},
			to: {path: '^packages/standard/src/'},
		},
		{
			name: 'public-not-to-private',
			comment: 'Nothing in the public tree may reference the private bot or its libraries.',
			severity: 'error',
			from: {path: '^packages/(core|standard)/src/|^packages/bot/src/main\\.ts$'},
			to: {path: 'warmind|screeps-combat'},
		},
	],
	options: {
		tsConfig: {fileName: 'tsconfig.json'},
		// Only used for its `resolve.alias`, see the file for details.
		webpackConfig: {fileName: '.dependency-cruiser.resolve.cjs'},
		// Count `import type` too: type-level coupling is still coupling.
		tsPreCompilationDeps: true,
		doNotFollow: {path: 'node_modules'},
		// Overlay and local override files are not part of the public tree.
		exclude: {path: 'warmind\\.local|\\.local\\.ts$'},
	},
};
