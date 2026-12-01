# Hivemind - Copilot Coding Agent Instructions

## Project Overview
**Hivemind** is an advanced AI bot for the game Screeps (https://screeps.com), written in **TypeScript**. The bot autonomously manages rooms, resources, expansion, construction, mining, power harvesting, commodities, and trading. It is designed to run on both private and official Screeps servers. The codebase contains ~12,000 lines of TypeScript across 201 source files.

**Key Details:**
- **Language:** TypeScript (transpiled to JavaScript via Rollup)
- **Runtime:** Node.js v16 (required - project will NOT build on Node v20+)
- **Size:** Medium (~200 TypeScript files, 12k+ lines)
- **Target Platform:** Screeps game servers
- **Build Tool:** Rollup with TypeScript plugin
- **Linter:** XO (ESLint wrapper)
- **Package Manager:** npm

---

## Critical Build Requirements

### **ALWAYS use Node.js v16**
The project requires Node.js v16 and **will fail to build** with Node v20 or later due to incompatible dependencies (tslib, rollup-plugin-typescript2). If you encounter build errors like "Package subpath './package.json' is not defined by exports", you are using the wrong Node version.

**To switch to Node 16:**
```bash
source /home/runner/.nvm/nvm.sh && nvm install 16 && nvm use 16
```

**Verification:**
```bash
node --version  # Should output v16.x.x
```

### **Required Local Configuration Files**
The build will fail without these files. `npm run build` creates missing ones automatically (`prebuild`), or create them **before** building:

```bash
cp packages/bot/settings.local.example.ts packages/bot/src/settings.local.ts
cp packages/bot/relations.local.example.ts packages/bot/src/relations.local.ts
cp packages/bot/plugins.local.example.ts packages/bot/src/plugins.local.ts
```

These files allow users to customize bot behavior, diplomatic relations and to install additional plugins. They are in `.gitignore` and should NOT be committed.

---

## Build & Test Commands

**Always run commands in this exact order:**

### 1. Install Dependencies
```bash
npm install
```
**Time:** ~5-10 seconds (after npm cache is populated)  
**Notes:** You may see deprecation warnings (urix, resolve-url, chokidar) and security vulnerabilities - these are pre-existing and can be ignored.

### 2. Build the Project
```bash
npm run build
```
**Equivalent to:** `npm run build -w screeps-bot-hivemind` (runs `rollup -c` in `packages/bot`)  
**Time:** ~14-16 seconds  
**Output:** Creates `packages/bot/dist/main.js` and `packages/bot/dist/main.js.map.js`

**Expected warnings during build:**
- Deprecation warning about tslib package exports - **safe to ignore**
- Circular dependency warnings about `cost-matrix.ts`, `room-defense.ts`, `nav-mesh.ts`, and `room-intel.ts` - **these are known and do not break functionality**
- "No destination specified - code will be compiled but not uploaded" - **normal** (upload requires `screeps.json` config)

**Build will fail if:**
- Node version is not 16
- Local settings files are missing (see above)

### 3. Lint the Code
```bash
npm test
```
**Equivalent to:** `xo`  
**Time:** ~3-5 seconds

**Important:** The codebase currently has **4000+ linting errors**. These are pre-existing issues. When making changes:
- Only fix linting errors **directly related** to your changes
- Do NOT attempt to fix all linting errors globally
- Focus on making your new code follow the linting rules

**Common XO rules to follow:**
- Use `===` instead of `==`
- Avoid `@typescript-eslint/no-unsafe-*` violations
- Follow brace-style: `stroustrup` (else/catch on new line)
- Use `'error'` log level for comma-dangle: `'always-multiline'`

---

## Project Structure

### Root Directory Files
- `package.json` - Private npm workspace root (`workspaces: ["packages/*"]`): shared dev dependencies, the `xo` config and the scripts `build`, `deploy`, `test`, `check`
- `tsconfig.json` - TypeScript compiler configuration; its `paths` resolve `@hivemind-bot/core` and `@hivemind-bot/standard` to `packages/*/src` (see "Packages" below)
- `packages/` - The workspace packages (see "Packages" below)
- `.nvmrc` - Node version specification (v16)
- `README.md` - User documentation
- `CHANGELOG.md` - Version history
- `snippets.js` - Console commands for manual bot interaction (not imported by code)
- `Gruntfile.example.js` - Example Grunt config for deploying to Screeps servers; copy it to `Gruntfile.cjs` (gitignored, holds credentials) for `npm run deploy`
- `.dependency-cruiser.cjs` - Dependency rules (`npm run check:deps`)
- `.gitignore` - Excludes `packages/*/src/*.local.ts`, `dist/`, `node_modules/`, `screeps.json`

### Packages (`/packages`)

The repository is an npm-workspaces monorepo. Each package has its own `package.json`; versions are kept in lockstep (the current one is in the root `package.json`; change it only with `node scripts/release.cjs version <x.y.z>`, see `RELEASING.md`). All three packages are public: `core` and `standard` are published as compiled ES modules with `.d.ts` (`packages/*/dist`, gitignored, built by `npm run build:packages`), `bot` as the bundled `dist/main.js`.

| Directory | Package | Contents |
|---|---|---|
| `packages/core` | `@hivemind-bot/core` | kernel, plugin API, settings/relations mechanism; `tsconfig.json` type-checks it in isolation |
| `packages/standard` | `@hivemind-bot/standard` | the standard bot as plugins (depends on core) |
| `packages/bot` | `screeps-bot-hivemind` | the entry point `src/main.ts`, `rollup.config.js`, the `*.local.example.ts` files and the build output `dist/main.js` (depends on core and standard) |

Sources of every package are in its `src/` directory. `@hivemind-bot/*` specifiers resolve through the `paths` in the root `tsconfig.json` (rollup-plugin-typescript2 does not cope with the workspace symlinks in `node_modules/@hivemind-bot`: it type-checks files twice). The symlinks only provide the npm-level dependency graph; every package must declare the packages it imports (`node scripts/check-packages.cjs`; `bot` lists `core` and `standard` as `devDependencies` because its bundle is self-contained). The packages' `package.json` must not contain a `sideEffects` field at all (never `false`: prototype modules are side-effect-only imports). The `exports` of `core` and `standard` are generated by `npm run build:packages`, never edit them by hand. The rollup config of `bot` resolves `@hivemind-bot/*` from the sources (`hivemindSources` plugin), not through those `exports`.

### Source Code Organization (`packages/*/src`)

The source is split into layers. **Dependencies only point downwards: `packages/bot/src/main.ts` → `packages/standard/src` → `packages/core/src`.** Core must not import anything from standard, not even types (enforced, see "Verifying Refactorings"). Imports within a package are relative (`../utils/cache`), imports across packages use the scoped specifier (`@hivemind-bot/core/utils/cache`, `@hivemind-bot/standard/room/room-manager`); `tsconfig.json` `paths` map the specifiers to `packages/core/src` and `packages/standard/src` (there is no `baseUrl`).

**Entry point:**
- `packages/bot/src/main.ts` - Imports prototypes and calls `createBot()` with the standard plugins plus `packages/bot/src/plugins.local.ts`, passing `packages/bot/src/settings.local.ts` and `packages/bot/src/relations.local.ts`

**Core (`packages/core/src`, `@hivemind-bot/core`) - kernel and mechanism, no bot behaviour:**
- `packages/core/src/index.ts` - Public API: `createBot`, `definePlugin`, plugin types
- `packages/core/src/plugin/` - Plugin API: `Plugin`/`ProcessSpec` types, plugin resolver, `createBot()` (global reset sequence and phased tick loop)
- `packages/core/src/hivemind.ts` - Core kernel/process scheduler
- `packages/core/src/settings-manager.ts` - Settings mechanism (layers: plugin settings, local settings, memory overrides); only declares the settings core needs, the rest is declared in `packages/standard/src/settings.d.ts`
- `packages/core/src/relations.ts` - Diplomatic relations mechanism (lists come from `packages/bot/src/relations.local.ts` through `createBot`)
- `packages/core/src/process/` - Process interface and base class
- `packages/core/src/utils/` - Container, logger (`debug`), segmented memory, stats, cpu, cache, ErrorMapper, Profiler
- `packages/core/src/screeps-api.d.ts` - TypeScript type definitions for the screeps API, similar to the "@types/screeps" package.

**Standard bot (`packages/standard/src`, `@hivemind-bot/standard`):**
- `packages/standard/src/standard-plugins/` - The standard bot as plugins (`standard.base`, `standard.strategy`, `standard.empire`): container services, creep roles, spawn roles, processes
- `packages/standard/src/settings.default.ts` - Default bot settings (`standard.base` provides them as its settings layer); `packages/standard/src/settings.d.ts` declares the setting keys
- `packages/standard/src/utilities.ts` - General utility functions
- `packages/standard/src/process/` - Game loop processes (cleanup, creeps, resources, rooms, trade, strategy, etc.)
- `packages/standard/src/process/strategy/` - High-level strategy processes (expand, scout, mining, power, deposits, intershard)
- `packages/standard/src/role/` - Creep role behaviors (brawler, builder, hauler, harvester, etc.)
- `packages/standard/src/spawn-role/` - Creep spawning logic per role
- `packages/standard/src/room/` - Room management (defense, planner, operation)
- `packages/standard/src/operation/` - Room operations (remote mining, expansion, etc.)
- `packages/standard/src/creep/` - Creep-specific logic and behaviors
- `packages/standard/src/dispatcher/` - Resource dispatching logic
- `packages/standard/src/empire/` - High-level multi-room management
- `packages/standard/src/prototype/` - Game object prototype extensions (Room, Creep, Structure, etc.)
- `packages/standard/src/utils/` - Utility modules (cost-matrix, nav-mesh, serialization, etc.)
- `packages/standard/src/report/` - Reporting and statistics
- `packages/standard/src/policy/` - `RoomPolicy` / `ShardPolicy` services

### Build Output
- `packages/bot/dist/main.js` - Bundled JavaScript output (uploaded to Screeps)
- `packages/bot/dist/main.js.map.js` - Source map for debugging

---

## GitHub Workflows & CI

### CI Pipeline (`.github/workflows/nodejs.yml`)
Runs on every push:
1. Checkout code
2. Setup Node.js v16
3. `npm install`
4. `npm run build --if-present`
5. `npm test` (runs XO linter)

**To pass CI, your changes must:**
- Build successfully with Node 16
- Not introduce new linting errors that fail the build (existing errors are tolerated)

### CodeQL Analysis (`.github/workflows/codeql-analysis.yml`)
- Runs on pushes to `master` and PRs to `master`
- Performs static security analysis on JavaScript
- Uses autobuild

---

## Common Development Workflows

### Making Code Changes
1. Ensure Node 16 is active
2. Create local config files if missing (see above)
3. Make your code changes
4. Build: `npm run build`
5. Fix any new build errors
6. Lint: `npm test`
7. Fix linting errors in YOUR changed files only
8. Test by reviewing generated `packages/bot/dist/main.js` (manual testing requires a Screeps server)

### Modifying Settings or Relations
- Edit `packages/standard/src/settings.default.ts` for default settings (declare new keys in `packages/standard/src/settings.d.ts`; core-only settings go into the `SettingsObject` in `packages/core/src/settings-manager.ts`)
- User-specific overrides go in `packages/bot/src/settings.local.ts` (do not commit)
- Edit `packages/core/src/relations.ts` for relations logic
- User-specific relations go in `packages/bot/src/relations.local.ts` (do not commit)

### Adding New Processes
1. Create new file in `packages/standard/src/process/` or appropriate subdirectory
2. Add a `ProcessSpec` to the `processes` list of a plugin in `packages/standard/src/standard-plugins/` (choose `phase`, `priority`, `interval` and optionally `when`). Order within a phase is plugin order, then declaration order. A later plugin can replace a process by using the same `id`.
3. Follow existing process structure (extend base `Process` class)

### Adding New Creep Roles
1. Create role behavior file in `packages/standard/src/role/`
2. Create spawn logic in `packages/standard/src/spawn-role/`
3. Add both to `creepRoles` / `spawnRoles` of a plugin in `packages/standard/src/standard-plugins/`

### Verifying Refactorings
- `node scripts/check-manifest.cjs` compares the bundle (`packages/bot/dist/manifest.json`, marker strings in `packages/bot/dist/main.js`) with the baseline in `scripts/baseline/`. Run after `npm run build`. Update `scripts/baseline/moves.json` (`renameMaps`, `renamePrefixes`, `removed`, `addedPrefixes`) when modules are deliberately moved or removed. All scripts read the source layout from `scripts/lib/layout.cjs`.
- `node scripts/check-plugins.cjs` checks the plugin resolver logic.
- `node scripts/check-layers.cjs` fails if a file in `packages/core/src` imports (value or type) anything outside core. `node scripts/check-core-types.cjs` type-checks core in isolation (`packages/core/tsconfig.json`), which catches core code using global types that only standard declares. `npm run check:deps` enforces the same rule (plus "no private references") with dependency-cruiser; cycles inside a package are tolerated.
- `npm run build:packages` compiles `core` then `standard` to `packages/*/dist` (`tsconfig.build.json` in each package). `node scripts/check-dist.cjs` checks the compiled output (every module compiled, declarations, the `exports`/`typesVersions` of the manifests resolve every `@hivemind-bot/...` specifier, entry declarations reference the ambient declarations and `all-declarations.d.ts`, tarball contents). `node scripts/check-consumer.cjs` packs both libraries, installs them into a scratch project without any `paths`, builds `scripts/consumer-fixture` (a bot with an example plugin) against them and compares the bundle with `packages/bot/dist` (run `npm run build` first); `--registry` uses the published versions instead.
- `node scripts/release.cjs version|pack|verify` and `RELEASING.md`: lockstep version bump, tarballs (the bot built from a pristine copy so no `*.local.ts` can leak), verification. Publishing is done by the user, never by an agent.
- `node scripts/check-packages.cjs` checks the workspace packages: root `workspaces`, lockstep versions, no `sideEffects: false`, declared `dependencies` match the actual imports, no relative import leaves a package.
- `npm run check` runs all of the above.
- `node scripts/check-codemod.cjs` is the self-test of `scripts/codemod-imports.cjs`, which rewrites import specifiers after files moved between packages (`--map <moves.json> [--moved] --root <dir> [--write]`, see the script header). `scripts/baseline/phase3-moves.json` is the move map of the core/standard split, also used by `check-manifest` to translate baseline module ids (`renameMaps` in `scripts/baseline/moves.json`).
- `node scripts/check-no-private.cjs` fails if anything below `packages/*/src`, the `.gitignore` or a `tsconfig*.json` mentions the private bot, the bad apple feature or the private combat library. Public code must stay free of those; run it after touching room, trade, spawn or planner code.
- `node scripts/build-pristine.cjs` builds a copy of the working tree **without** gitignored files (so the default `*.local.ts` are used) and checks it against the public baseline. This is the check that catches type-level leaks (e.g. reading a `Memory` field that only a private plugin declares).
- In the game console, `hivemindBot.describe()` lists plugins, phases, processes, roles and services in execution order.

---

## Known Issues & Workarounds

### Issue: Build fails with tslib error
**Error:** `Package subpath './package.json' is not defined by "exports"`  
**Cause:** Using Node v20+ instead of v16  
**Fix:** Switch to Node 16 (see above)

### Issue: Build fails with "Cannot find module 'settings.local'"
**Cause:** Missing required local configuration files  
**Fix:** Copy example files: `cp packages/bot/settings.local.example.ts packages/bot/src/settings.local.ts && cp packages/bot/relations.local.example.ts packages/bot/src/relations.local.ts && cp packages/bot/plugins.local.example.ts packages/bot/src/plugins.local.ts`

### Issue: Circular dependency warnings during build
**Status:** Known issue, does not break functionality  
**Action:** Ignore these warnings (cost-matrix.ts, room-defense.ts, nav-mesh.ts, room-intel.ts)

### Issue: 4000+ linting errors reported
**Status:** Pre-existing codebase issues  
**Action:** Only fix linting errors in files you modify; do not attempt global fixes

---

## Architecture Notes

**Process System:** The bot uses a process-based architecture with a kernel (`packages/core/src/hivemind.ts`) that schedules processes with priorities (ALWAYS, HIGH, LOW). Processes run each game tick.

**Memory Management:** Heavy use of `Memory` object and segmented memory for persistence across ticks. Room intel and room planner use segmented memory to reduce Memory usage.

**Private bot:** The author's own bot lives in a separate, private repository next to this one. It consumes `@hivemind-bot/core` and `@hivemind-bot/standard` and adds its behaviour as a plugin (`createBot([...standardPlugins, privatePlugin])`). Nothing private belongs into this tree: no code, settings, season code, ignore entries or compiler paths. Anything the private bot needs from the standard bot becomes a plugin seam here (see below).

**Policy seams:** Standard code must not know about special rooms or shards of a particular plugin. It asks the `RoomPolicy` / `ShardPolicy` services (`packages/standard/src/policy/`) instead: is a room reserved, should resources be sent there, does it need a custom planner variation builder, and so on. Defaults describe a bot without special rooms. A plugin overrides the service in its `services` with a subclass. For behaviour that does not fit a question, classes expose small overridable hook methods (e.g. `UpgraderSpawnRole.limitUpgraderAmount`, `BuilderSpawnRole.getExtraWorkParts`, `TradeProcess.manageSpecialRoomEnergyTrade`); plugins replace the class through `spawnRoles` or by overriding a process spec with the same `id`.

**Prototypes:** Game objects (Room, Creep, Structure, ConstructionSite) are extended with custom methods via prototype files in `packages/standard/src/prototype/`.

**Nav Mesh:** Custom pathfinding using nav mesh (`packages/standard/src/utils/nav-mesh.ts`) and cost matrices (`packages/standard/src/utils/cost-matrix.ts`).

**Operations:** High-level strategies (remote mining, expansion, power harvesting) are managed as "operations" with stat tracking.

Avoid using FIND_ calls if at all possible. A lot of data is already aggregated globally or at the room level. Examples:
- `room.creeps`
- `room.structuresByType[STRUCTURE_WALL]`
- `room.myStructuresByType[STRUCTURE_SPAWN]`

---

## Important Guidelines

1. **Always use Node 16** - the project will not build on newer versions.
2. **Always create local config files** before building (see Required Local Configuration Files).
3. **Test your changes** by building after each significant modification.
4. **Do not fix pre-existing linting errors** unless they are in files you are actively modifying.
5. **Follow the existing code style** - use existing files as templates.
6. **Build time is ~15 seconds** - allow adequate time for builds to complete.
7. **Circular dependencies during build are expected** - do not try to fix them.
8. **The codebase is game-specific** - changes must work within Screeps' game engine constraints.
9. **No unit tests exist** - validation requires running on a Screeps server (manual testing).
10. **Don't commit** - the user will handle git operations.

---

## Quick Reference Commands

```bash
# Setup (one-time)
source /home/runner/.nvm/nvm.sh && nvm use 16
cp packages/bot/settings.local.example.ts packages/bot/src/settings.local.ts
cp packages/bot/relations.local.example.ts packages/bot/src/relations.local.ts
cp packages/bot/plugins.local.example.ts packages/bot/src/plugins.local.ts

# Standard workflow
npm install     # Install dependencies (~5-10 sec)
npm run build   # Build project (~15 sec)
npm test        # Lint code (~3-5 sec)

# Clean build (if needed)
rm -rf packages/bot/dist node_modules packages/bot/src/*.local.ts
```
