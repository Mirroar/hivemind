import path from 'path';
import commonjs from '@rollup/plugin-commonjs';
import resolve from '@rollup/plugin-node-resolve';
import {terser} from 'rollup-plugin-terser';
import typescript from 'rollup-plugin-typescript2';
import manifest from './rollup-plugin-manifest.js';

// A bot that is built against the packed packages exactly like a third-party
// bot would be: no `paths`, no aliases, everything through `node_modules`.
export default {
	input: 'src/main.ts',
	output: {
		file: 'dist/main.js',
		format: 'cjs',
	},
	plugins: [
		resolve({rootDir: __dirname, preferBuiltins: false}),
		commonjs(),
		typescript({
			tsconfig: path.join(__dirname, 'tsconfig.json'),
			cacheRoot: path.join(__dirname, 'node_modules/.cache/rollup-plugin-typescript2'),
		}),
		terser({
			format: {
				comments: false,
			},
			compress: false,
		}),
		manifest({root: __dirname}),
	],
};
