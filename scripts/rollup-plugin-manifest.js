import fs from 'fs';
import path from 'path';

/**
 * Rollup plugin that writes a manifest of all modules included in the bundle.
 *
 * The manifest maps repo-relative module ids to their rendered length and is
 * used by `scripts/check-manifest.cjs` to verify that refactors did not drop
 * or add modules unexpectedly.
 */
export default function manifest(options = {}) {
	const target = options.file || 'dist/manifest.json';
	const cwd = process.cwd();

	// Makes ids machine independent: absolute paths become relative to the repo
	// root, keeping rollup's \0 prefix for virtual modules.
	function normalize(id) {
		const virtual = id.startsWith('\0') ? '\0' : '';
		const file = virtual ? id.slice(1) : id;
		return path.isAbsolute(file) ? virtual + path.relative(cwd, file) : id;
	}

	return {
		name: 'hivemind-manifest',
		generateBundle(_outputOptions, bundle) {
			const modules = {};
			let total = 0;
			for (const chunk of Object.values(bundle)) {
				if (chunk.type !== 'chunk') continue;

				for (const [id, info] of Object.entries(chunk.modules)) {
					const key = normalize(id);
					modules[key] = (modules[key] || 0) + info.renderedLength;
					total += info.renderedLength;
				}
			}

			const sorted = {};
			for (const key of Object.keys(modules).sort()) sorted[key] = modules[key];

			fs.mkdirSync(path.dirname(target), {recursive: true});
			fs.writeFileSync(target, JSON.stringify({totalRenderedLength: total, modules: sorted}, null, 1));
		},
	};
}
