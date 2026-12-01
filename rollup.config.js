import fs from 'fs';
import clear from 'rollup-plugin-clear';
import commonjs from '@rollup/plugin-commonjs';
import resolve from '@rollup/plugin-node-resolve';
import screeps from 'rollup-plugin-screeps';
import { terser } from 'rollup-plugin-terser';
import typescript from 'rollup-plugin-typescript2';
import manifest from './scripts/rollup-plugin-manifest.js';

let cfg;
const dest = process.env.DEST;
if (!dest) {
	console.log('No destination specified - code will be compiled but not uploaded');
}
else if ((cfg = require('./screeps.json')[dest]) == null) {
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
		resolve({rootDir: './src', preferBuiltins: false}),
		commonjs(),
		typescript({
			// A local config may add path mappings for a private overlay.
			tsconfig: fs.existsSync('./tsconfig.local.json') ? './tsconfig.local.json' : './tsconfig.json',
			filterRoot: './src',
		}),
		terser({
			format: {
				comments: false
			},
			compress: false
		}),
		manifest(),
		screeps({config: cfg, dryRun: cfg == null}),
	],
};
