// Game domain: maps (map database; docs/game/api/maps.md).
//
// Registers (called once by ../index.ts, after the foundation) the handlers
// of `maps.loaded`, `maps.playtime`, `maps.round.end`, `maps.kills`,
// `maps.objective` (class progress), `maps.rate` (class social, immediate),
// `maps.rate.prompt` (class settings) and `maps.feedback` (social, immediate). Only official servers' events are
// counted: a community or dev token can open a session for anyone, so its
// map events are accepted and ignored (`counted: false` / `not-counted`).
// The effects live in services/maps (shared with the website routes and the
// demo seed). The read endpoint `GET /maps/rating` is in
// routes/game/domains/maps.ts.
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
import { clampSlices, creditWindow } from "../../maps/playtime";
import { rateMap, ratingStatus, setRatePrompt } from "../../maps/rating";
import { type EventCtx, registerEvent } from "../core/registry";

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
		ctx.audit({ map: p.map, records: result.records, winner: p.winner });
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
		return { counted };
	});

	registerEvent(mapsObjective, async (ctx, p) => {
		if (!counts(ctx)) {
			return { counted: false };
		}
		await ingestObjective({ at: ctx.occurredAt, ...p }, ctx.session);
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
