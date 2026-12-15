// Website actions that run a game handler (claim or drop a contract from the
// contracts hub): the same code as the in-game event, inside one Mongo
// transaction, with an `EventCtx` that has no game server behind it.
//
// - value changes are booked against `ledgerRef` (the run), reason `site:*`;
// - server-local XP boosts do not apply (`origin: "site"`, economy boosts);
// - `hot` / `touch` / `notice` are dropped: the rev watches on the written
//   collections (contract_runs, profiles, store_inventory) tell the game;
// - no server budget is metered (the site is not a game server);
// - `reject` throws a `DomainError` with the handler's code (404 for NOT_FOUND, else 409).
import { DomainError } from "@hype/contracts/errors";
import { mongoose, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { DEFAULT_BUDGETS } from "@hype/game-contract";

import type { EventCtx } from "./registry";
import { createRewardKernel } from "./rewards";
import type { GameProfile, GameServerCtx, ObjectId } from "./types";

/** Stands in for the game server: no capabilities, UTC clock, never stored. */
const SITE_SERVER: GameServerCtx = {
	_id: new mongoose.Types.ObjectId("000000000000000000000000"),
	address: "site",
	budgets: DEFAULT_BUDGETS.official,
	capabilities: [],
	devSteamIds: [],
	name: "titan.tf",
	region: "UTC",
	suspended: false,
	tags: [],
	trust: "official",
};

export interface SiteActionInput {
	/** The document the action is about: ledger ref of every value change. */
	ledgerRef: { id: ObjectId; type: string };
	now?: Date;
	/** Event-like type for logs and ledger meta, e.g. `site.contracts.turnIn`. */
	type: string;
	userId: ObjectId | string;
}

/** Thrown for a missing profile (signed-in user who never got one). */
export class SiteActionError extends DomainError {
	constructor(status: 404 | 409 | 503, code: string, message?: string) {
		super(status, code, message);
		this.name = "SiteActionError";
	}
}

function siteCtx(
	input: SiteActionInput,
	profile: GameProfile,
	session: mongoose.ClientSession,
	occurredAt: Date
): EventCtx {
	let ctx: EventCtx | null = null;
	const self = (): EventCtx => ctx as EventCtx;
	const gameEventId = new mongoose.Types.ObjectId();
	ctx = {
		afterCommit() {
			// Site actions have no after-commit work (no Discord, no batch replies).
		},
		audit() {
			// The ledger rows and the staff-free request log are the audit.
		},
		budget() {
			// Budgets meter game servers; the website is not one.
		},
		eventId: `site:${String(gameEventId)}`,
		gameEventId,
		hot() {
			// The rev watches bump the sections the game reloads.
		},
		install: { firstSeenAt: occurredAt, installId: "site" },
		ledgerRef: input.ledgerRef,
		notice() {
			// The website answers with the result; there is no in-game notice.
		},
		occurredAt,
		origin: "site",
		profile,
		receivedAt: occurredAt,
		reject(code, message) {
			throw new SiteActionError(
				code === "NOT_FOUND" ? 404 : 409,
				code,
				message
			);
		},
		retry(code) {
			throw new SiteActionError(503, code);
		},
		rewards: createRewardKernel(self),
		server: SITE_SERVER,
		session,
		sessionId: null,
		steamId: profile.steamId,
		touch() {
			// See `hot`.
		},
		type: input.type,
		userId: profile.userId as ObjectId,
	};
	return ctx;
}

/** Run `fn` as the signed-in user in one transaction. */
export async function runSiteAction<T>(
	input: SiteActionInput,
	fn: (ctx: EventCtx) => Promise<T>
): Promise<T> {
	const userId = new mongoose.Types.ObjectId(String(input.userId));
	return await withTransaction(async (session) => {
		const profile = await ProfileModel.findOne({ userId }, null, {
			session,
		}).lean<GameProfile>();
		if (!profile?.steamId) {
			throw new SiteActionError(404, "PROFILE_NOT_FOUND", "No profile");
		}
		return await fn(siteCtx(input, profile, session, input.now ?? new Date()));
	});
}
