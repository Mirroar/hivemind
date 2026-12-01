/**
 * Module resolution for dependency-cruiser (mirrors the `paths` of
 * tsconfig.json, which it cannot use without a `baseUrl`).
 */
const path = require('path');

module.exports = {
	resolve: {
		extensions: ['.ts', '.js'],
		alias: {
			'@hivemind-bot/core$': path.resolve(__dirname, 'packages/core/src/index.ts'),
			'@hivemind-bot/core': path.resolve(__dirname, 'packages/core/src'),
			'@hivemind-bot/standard': path.resolve(__dirname, 'packages/standard/src'),
		},
	},
};
