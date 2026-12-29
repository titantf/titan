// Game domain: maps (map database; docs/game/api/maps.md).
//
// Registers (called once by ../index.ts, after the foundation) the handlers
// of `maps.loaded`, `maps.playtime`, `maps.round.end`, `maps.kills`,
// `maps.objective` (class progress), `maps.rate` (class social, immediate),
// `maps.rate.prompt` (class settings) and `maps.feedback` (social, immediate). Only official servers' events are
// counted: a community or dev token can open a session for anyone, so its
// map events are accepted and ignored (`counted: false` / `not-counted`).
// The effects live in services/maps (shared with the website routes). What
// all players of a map share is added up a few seconds after the event
// (services/maps/play-fold.ts, #4612; job `game-maps-fold`). The read
// endpoint `GET /maps/rating` is in routes/game/domains/maps.ts.
import {
	mapsFeedback,
	mapsKills,
	mapsLoaded,
	mapsObjective,
	mapsPlaytime,
	mapsRate,
	mapsRatePrompt,
	mapsRoundEnd,
} from "@hype/game-contract";

import { storeFeedback } from "../../maps/feedback";
import {
	ingestKills,
	ingestMapLoaded,
	ingestObjective,
	ingestPlaytime,
	ingestRoundEnd,
} from "../../maps/ingest";
import { foldMapPlayLater } from "../../maps/play-fold";
import { clampSlices, creditWindow } from "../../maps/playtime";
import { rateMap, ratingStatus, setRatePrompt } from "../../maps/rating";
import { playPaysNothing } from "../core/idle-server";
import { type EventCtx, registerEvent } from "../core/registry";
import { dropRoundArt } from "../economy/art-drops";
import { settleRound } from "../win-run/rounds";
import { countLoadoutKills } from "./loadout-kills";
import { countStrangeKills } from "./strange-kills";
import { noteStrangeKills } from "./strange-proof";

let registered = false;

/** Map stats and ratings count from official servers only. */
const counts = (ctx: EventCtx) => ctx.server.trust === "official";

/** Register the maps domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(mapsLoaded, async (ctx, p) => {
		if (!counts(ctx)) {
			return { counted: false, created: false };
		}
		const { created } = await ingestMapLoaded(
			{ at: ctx.occurredAt, bspCrc: p.bspCrc, map: p.map },
			ctx.session
		);
		ctx.audit({ bspCrc: p.bspCrc, map: p.map });
		return { counted: true, created };
	});

	registerEvent(mapsPlaytime, async (ctx, p) => {
		const requested = p.slices.reduce((sum, s) => sum + s.seconds, 0);
		if (!(counts(ctx) && ctx.steamId && ctx.sessionId)) {
			return { clamped: 0, counted: false, credited: 0 };
		}
		const allowed = await creditWindow(
			{ at: ctx.occurredAt, requested, sessionId: ctx.sessionId },
			ctx.session
		);
		const credited = await ingestPlaytime(
			{
				at: ctx.occurredAt,
				map: p.map,
				slices: clampSlices(p.slices, allowed),
				steamId: ctx.steamId,
			},
			ctx.session
		);
		if (credited > 0) {
			ctx.afterCommit(foldMapPlayLater);
		}
		if (credited < requested) {
			ctx.audit({ clamped: requested - credited, map: p.map });
		}
		return { clamped: requested - credited, counted: true, credited };
	});

	registerEvent(mapsRoundEnd, async (ctx, p) => {
		if (!counts(ctx)) {
			return { counted: false, records: [] };
		}
		const result = await ingestRoundEnd(
			{ at: ctx.occurredAt, ...p },
			ctx.session
		);
		if (result.counted) {
			ctx.afterCommit(foldMapPlayLater);
		}
		// Art pieces (#301), not on idle servers.
		const art = playPaysNothing(ctx.server) ? [] : await dropRoundArt(ctx, p);
		const winRuns = await settleRound(ctx, p);
		ctx.audit({
			...(art.length > 0 ? { art } : {}),
			map: p.map,
			records: result.records,
			winner: p.winner,
			...(winRuns.length > 0 ? { winRuns } : {}),
		});
		return result;
	});

	registerEvent(mapsKills, async (ctx, p) => {
		if (!counts(ctx)) {
			return { counted: 0 };
		}
		const counted = await ingestKills(
			{ at: ctx.occurredAt, kills: p.kills, map: p.map },
			ctx.session
		);
		ctx.afterCommit(foldMapPlayLater);
		// Strange items (#316) and Strange weapons of TF2 loadouts (#1886) count
		// from the same batch, not on idle servers.
		if (!playPaysNothing(ctx.server)) {
			await countStrangeKills(p.kills, ctx.session, ctx.server, (items) =>
				noteStrangeKills(ctx, p.map, items)
			);
			await countLoadoutKills(p.kills, ctx.session);
		}
		return { counted };
	});

	registerEvent(mapsObjective, async (ctx, p) => {
		if (!counts(ctx)) {
			return { counted: false };
		}
		await ingestObjective({ at: ctx.occurredAt, ...p }, ctx.session);
		ctx.afterCommit(foldMapPlayLater);
		return { counted: true };
	});

	registerEvent(mapsRate, async (ctx, p) => {
		if (!(counts(ctx) && ctx.steamId)) {
			const status = await ratingStatus(p.map, ctx.steamId ?? "-");
			return {
				average: status.average,
				count: status.count,
				minutesToRate: status.minutesToRate,
				outcome: "not-counted" as const,
				stars: status.stars,
			};
		}
		const result = await rateMap(
			{
				at: ctx.occurredAt,
				map: p.map,
				source: "game",
				stars: p.stars,
				steamId: ctx.steamId,
				userId: ctx.userId,
			},
			ctx.session
		);
		ctx.audit({ map: p.map, outcome: result.outcome, stars: p.stars });
		return {
			average: result.average,
			count: result.count,
			minutesToRate: result.minutesToRate,
			outcome: result.outcome,
			stars: result.stars,
		};
	});

	registerEvent(mapsFeedback, async (ctx, p) => {
		if (!(counts(ctx) && ctx.steamId)) {
			return { outcome: "not-counted" as const, waitSeconds: 0 };
		}
		const result = await storeFeedback(
			{
				at: ctx.occurredAt,
				map: p.map,
				server: ctx.server.name || ctx.server.address,
				steamId: ctx.steamId,
				text: p.text,
				userId: ctx.userId,
			},
			ctx.session
		);
		ctx.audit({ map: p.map, outcome: result.outcome });
		return result;
	});

	registerEvent(mapsRatePrompt, async (ctx, p) => {
		if (!(counts(ctx) && ctx.steamId)) {
			return { applied: false };
		}
		const applied = await setRatePrompt(
			{
				at: ctx.occurredAt,
				choice: p.choice,
				map: p.map,
				steamId: ctx.steamId,
			},
			ctx.session
		);
		return { applied };
	});
}
