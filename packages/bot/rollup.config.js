import fs from 'fs';
import path from 'path';
import clear from 'rollup-plugin-clear';
import commonjs from '@rollup/plugin-commonjs';
import resolve from '@rollup/plugin-node-resolve';
import screeps from 'rollup-plugin-screeps';
import {terser} from 'rollup-plugin-terser';
import typescript from 'rollup-plugin-typescript2';
import manifest from '../../scripts/rollup-plugin-manifest.js';

// This config is run by `npm run build` with `packages/bot` as the working
// directory; everything shared lives in the repository root.
const repoRoot = path.resolve(__dirname, '../..');

let cfg;
const dest = process.env.DEST;
if (!dest) {
	console.log('No destination specified - code will be compiled but not uploaded');
}
else if ((cfg = require(path.join(repoRoot, 'screeps.json'))[dest]) == null) {
	throw new Error('Invalid upload destination');
}

// A local config may add path mappings for a private overlay.
const localTsconfig = path.join(repoRoot, 'tsconfig.local.json');

export default {
	input: 'src/main.ts',
	output: {
		file: 'dist/main.js',
		format: 'cjs',
		// sourcemap: true,
	},

	plugins: [
		clear({targets: ['dist']}),
		resolve({rootDir: repoRoot, preferBuiltins: false}),
		commonjs(),
		typescript({
			tsconfig: fs.existsSync(localTsconfig) ? localTsconfig : path.join(repoRoot, 'tsconfig.json'),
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
