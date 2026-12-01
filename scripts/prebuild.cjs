#!/usr/bin/env node

/**
 * Prebuild script to ensure local configuration files exist.
 *
 * Copies example files to src/ if the local versions don't exist.
 * This allows the build to succeed in CI environments while still
 * allowing users to customize their local configurations.
 */

const fs = require('fs');
const path = require('path');
const layout = require('./lib/layout.cjs');

const files = [
	{
		example: 'settings.local.example.ts',
		target: 'settings.local.ts',
	},
	{
		example: 'relations.local.example.ts',
		target: 'relations.local.ts',
	},
	{
		example: 'plugins.local.example.ts',
		target: 'plugins.local.ts',
	},
];

for (const file of files) {
	const examplePath = path.join(layout.root, layout.examplesDir, file.example);
	const targetRelative = path.join(layout.localFilesDir, file.target);
	const targetPath = path.join(layout.root, targetRelative);

	if (fs.existsSync(targetPath)) {
		console.log(`${targetRelative} already exists, skipping`);
	}
	else {
		console.log(`Creating ${targetRelative} from ${file.example}`);
		fs.copyFileSync(examplePath, targetPath);
	}
}

console.log('Prebuild complete');
