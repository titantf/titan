// Shared types of the game API services (no runtime code).

import type { mongoose, Profile } from "@hype/db";
import type { EventClass, ServerBudgets, Trust } from "@hype/game-contract";

export type ObjectId = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;

/** Profile document as handlers receive it (lean). */
export type GameProfile = Profile & { _id: ObjectId };

/** The calling game server, resolved from its Bearer token. */
export interface GameServerCtx {
	_id: ObjectId;
	address: string;
	/** Effective budgets (tier defaults merged with per-server overrides). */
	budgets: ServerBudgets;
	/** Effective capabilities (per-server override or the tier's defaults). */
	capabilities: readonly EventClass[];
	devSteamIds: readonly string[];
	name: string;
	region: string;
	suspended: boolean;
	tags: readonly string[];
	trust: Trust;
}

export interface InstallCtx {
	/** Boot of the plugin that sent this batch. */
	bootId?: string;
	firstSeenAt: Date;
	installId: string;
}

export type HotValue = number | string | boolean;

/** Value flow a handler caused (counted against the server's hourly budgets, §9.2). */
export type BudgetField = keyof ServerBudgets;
