// Idle servers pay nothing for play (titantf/titan#1728): no kill, assist,
// objective or round win there gives XP, credits or drops. The plugins follow
// the same rule (titan/nopay.inc); this refuses what a server sends all the
// same, such as an older plugin build.
//
// Play does move contracts, quests and challenges there, so the idle server is
// worth a visit, AFK or not (the plugins send it with `titan_idle_law 1`, the
// default). Their counters pass as on any server.
//
// A server is an idle one by its tag (`idle`, or `sandbox` as in the plugins).
// Refused counters are ignored and listed in the event's audit, refused events
// are `rejected IDLE_SERVER`. Time played, strange weapon levels and what a
// player does on the website still pay.
import { PET_TASK_CODES } from "@hype/contracts/pets/tasks";

import type { EventCtx } from "./registry";
import type { GameServerCtx } from "./types";

const NO_PAY_TAG = /^(?:idle|sandbox)$/iu;

/** Does play pay nothing on this server? */
export const playPaysNothing = (server: Pick<GameServerCtx, "tags">): boolean =>
	server.tags.some((tag) => NO_PAY_TAG.test(tag.trim()));

/**
 * Law modules that count there even with `titan_idle_law 0`, and for a boss
 * through a "Be the …" item: time played, opening the inventory (the First
 * steps of a new player, #2089), being there at the New Year show (#1684),
 * what a player hands in, and a bowling pin (#4916).
 * A trailing `*` is any ending. The same list as TitanNoPay_CodeCounts, with
 * the pet tasks (#2592): time not AFK with a pet, meals and hatches, which the
 * server counts by itself and no plugin sends.
 */
export const IDLE_LAW_CODES = [
	"play_time",
	"play_active",
	"open_inventory",
	"take_job",
	"finish_job*",
	"complete_quest",
	"place_bounty",
	"newyear_show",
	"bowl_pin",
	...PET_TASK_CODES,
] as const;

/** Does this law module count on an idle server with `titan_idle_law 0`? */
export const idleLawCounts = (code: string): boolean =>
	IDLE_LAW_CODES.some((known) =>
		known.endsWith("*") ? code.startsWith(known.slice(0, -1)) : code === known
	);

/** Counters of play. `stat:adSeconds` is time played, like `playtime`. */
const PLAY_PREFIXES = new Set(["amount", "legend", "mission", "stat", "xp"]);
const PLAY_KEYS = /^couple:score(?::|$)/u;
const TIME_KEYS = new Set(["stat:adSeconds"]);

const isPlayCounter = (key: string): boolean =>
	!TIME_KEYS.has(key) &&
	(PLAY_PREFIXES.has(key.split(":", 1)[0] ?? "") || PLAY_KEYS.test(key));

interface Split<E> {
	allowed: E[];
	refused: string[];
}

const appliesTo = (ctx: EventCtx): boolean =>
	ctx.origin !== "site" && playPaysNothing(ctx.server);

function split<E extends { key: string }>(
	entries: E[],
	refuse: (entry: E) => boolean
): Split<E> {
	const refused = entries.filter(refuse).map((entry) => entry.key);
	return {
		allowed:
			refused.length > 0 ? entries.filter((entry) => !refuse(entry)) : entries,
		refused,
	};
}

/** Counters that may count here: on an idle server none of play. */
export function refuseIdleCounters<E extends { key: string }>(
	ctx: EventCtx,
	entries: E[]
): Split<E> {
	if (!appliesTo(ctx)) {
		return { allowed: entries, refused: [] };
	}
	const done = split(entries, ({ key }) => isPlayCounter(key));
	if (done.refused.length > 0) {
		ctx.audit({ idleServer: done.refused });
	}
	return done;
}

/** Events that pay for play: refused as a whole. */
const PLAY_EVENTS = new Set([
	"casino.bounty.claim",
	"economy.breakthrough",
	"legend.loot",
	"missions.complete",
	"mvm.challenge.complete",
	"mvm.mission.complete",
	"seasonal.boss.defeated",
	"sidequests.complete",
	"store.showdown.win",
	"teamcontracts.complete",
]);

/**
 * Does this event pay for play? Of `economy.loot` only the item for time
 * played does not.
 */
export function paysForPlay(type: string, payload: unknown): boolean {
	if (type === "economy.loot") {
		return (payload as { source?: string }).source !== "timer";
	}
	return PLAY_EVENTS.has(type);
}
