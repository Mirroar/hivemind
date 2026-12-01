// The references make consumers of the compiled package see the ambient declarations.
/* eslint-disable @typescript-eslint/triple-slash-reference */
/// <reference path="./screeps-api.d.ts" />
/// <reference path="./utils/Profiler/typings.d.ts" />

export {createBot, definePlugin, PHASES} from './plugin';
export type {Bot, BotOptions, HookName, Phase, Plugin, ProcessSpec} from './plugin';
