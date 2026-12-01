import path from 'path';
import clear from 'rollup-plugin-clear';
import commonjs from '@rollup/plugin-commonjs';
import resolve from '@rollup/plugin-node-resolve';
import screeps from 'rollup-plugin-screeps';
import {terser} from 'rollup-plugin-terser';
import ts from 'typescript';
import typescript from 'rollup-plugin-typescript2';
import manifest from '../../scripts/rollup-plugin-manifest.js';

// This config is run by `npm run build` with `packages/bot` as the working
// directory; everything shared lives in the repository root.
const repoRoot = path.resolve(__dirname, '../..');

const tsconfigPath = path.join(repoRoot, 'tsconfig.json');
const tsOptions = ts.parseJsonConfigFileContent(ts.readConfigFile(tsconfigPath, ts.sys.readFile).config, ts.sys, repoRoot).options;

/**
 * Resolves `@hivemind-bot/*` from the sources through the `paths` of
 * tsconfig.json. The workspace packages in `node_modules` have an `exports`
 * map pointing to their compiled output, which must not win over the sources
 * (the sources are type-checked, and this is the bundle the checks compare).
 */
function hivemindSources() {
	return {
		name: 'hivemind-sources',
		resolveId(source, importer) {
			if (!source.startsWith('@hivemind-bot/') || !importer) return null;

			const {resolvedModule} = ts.resolveModuleName(source, importer, tsOptions, ts.sys);
			return resolvedModule && !resolvedModule.resolvedFileName.endsWith('.d.ts') ? resolvedModule.resolvedFileName : null;
		},
	};
}

let cfg;
const dest = process.env.DEST;
if (!dest) {
	console.log('No destination specified - code will be compiled but not uploaded');
}
else if ((cfg = require(path.join(repoRoot, 'screeps.json'))[dest]) == null) {
	throw new Error('Invalid upload destination');
}

export default {
	input: 'src/main.ts',
	output: {
		file: 'dist/main.js',
		format: 'cjs',
		// sourcemap: true,
	},

	plugins: [
		clear({targets: ['dist']}),
		hivemindSources(),
		resolve({rootDir: repoRoot, preferBuiltins: false}),
		commonjs(),
		typescript({
			tsconfig: path.join(repoRoot, 'tsconfig.json'),
			// The sources of all packages are below `packages/`.
			filterRoot: repoRoot,
			cacheRoot: path.join(repoRoot, 'node_modules/.cache/rollup-plugin-typescript2'),
		}),
		terser({
			format: {
				comments: false
			},
			compress: false
		}),
		manifest({root: repoRoot}),
		screeps({config: cfg, dryRun: cfg == null}),
	],
};
