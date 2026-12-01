#!/usr/bin/env node

/**
 * Copies README, LICENSE and CHANGELOG of the repository root into a package
 * directory, so they end up in its tarball. Run by each package's `prepack`
 * (working directory = the package) or with a package directory as argument.
 * The copies are gitignored.
 *
 * Usage: node scripts/copy-package-docs.cjs [packageDir]
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const target = path.resolve(process.argv[2] || process.cwd());

for (const file of ['README.md', 'LICENSE', 'CHANGELOG.md']) {
	fs.copyFileSync(path.join(root, file), path.join(target, file));
}
