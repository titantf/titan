// Ingest of the maps domain's game events into the map database. Each
// function writes one event's effect; the game event handlers call them
// inside the event transaction (exactly once per event id), and the demo
// seed replays simulated rounds through the same functions.
import { MapDayModel, MapEntryModel, MapPlayerStatModel } from "@hype/db";
import {
	MAP_RECORD_MIN_HUMANS,
	MAP_RECORD_MIN_ROUND_SECONDS,
	type MapKillRow,
	tfClassName,
} from "@hype/game-contract";
import type { ClientSession } from "mongoose";

import { type HeatInput, offerHeat } from "./heat";
import { dayKey, mapKey, opts } from "./keys";
import { bumpPlayers, type PlayerDelta } from "./players";
import { improveRecord } from "./records";

type Session = ClientSession | null;
export type RoundWinner = "red" | "blu" | "stalemate";

const TEAM_OF_WINNER: Record<RoundWinner, number | null> = {
	blu: 3,
	red: 2,
	stalemate: null,
};

/** Create the map's record when it is new; returns true when it was created. */
export async function ensureMapEntry(
	name: string,
	at: Date,
	session: Session
): Promise<boolean> {
	const res = await MapEntryModel.updateOne(
		{ name: mapKey(name) },
		{
			$max: { lastPlayedAt: at },
			$setOnInsert: { addedAt: at, name: mapKey(name) },
		},
		{ ...opts(session), upsert: true }
	);
	return res.upsertedCount > 0;
}

/** `maps.loaded`: the map exists, and the servers run this BSP version. */
export async function ingestMapLoaded(
	input: { at: Date; bspCrc: string | null; map: string },
	session: Session
): Promise<{ created: boolean }> {
	const created = await ensureMapEntry(input.map, input.at, session);
	if (input.bspCrc) {
		await MapEntryModel.updateOne(
			{ name: mapKey(input.map) },
			{ $set: { "capture.currentBspCrc": input.bspCrc } },
			opts(session)
		);
	}
	return { created };
}

/** `maps.playtime` (already clamped): seconds per class and team. */
export async function ingestPlaytime(
	input: {
		at: Date;
		map: string;
		slices: { class: number; seconds: number; team: number }[];
		steamId: string;
	},
	session: Session
): Promise<number> {
	const inc: Record<string, number> = {};
	let total = 0;
	for (const s of input.slices) {
		const name = tfClassName(s.class);
		if (!name || s.seconds <= 0) {
			continue;
		}
		total += s.seconds;
		const path = `classes.${name}.seconds`;
		inc[path] = (inc[path] ?? 0) + s.seconds;
	}
	if (total === 0) {
		return 0;
	}
	await ensureMapEntry(input.map, input.at, session);
	await MapDayModel.updateOne(
		{ day: dayKey(input.at), mapName: mapKey(input.map) },
		{ $inc: { ...inc, trackedSeconds: total } },
		{ ...opts(session), upsert: true }
	);
	await bumpPlayers(
		input.map,
		input.at,
		new Map([[input.steamId, { seconds: total }]]),
		session
	);
	return total;
}

/** `maps.round.end`: the round, team wins, players' rounds and the records. */
export async function ingestRoundEnd(
	input: {
		at: Date;
		humans: number;
		map: string;
		players: { bestLife: number; steamId: string; team: number }[];
		seconds: number;
		winner: RoundWinner;
	},
	session: Session
): Promise<{ counted: boolean; records: string[] }> {
	// Bots only: nothing a player did.
	if (input.humans === 0 && input.players.length === 0) {
		return { counted: false, records: [] };
	}
	const map = mapKey(input.map);
	await ensureMapEntry(map, input.at, session);
	await MapDayModel.updateOne(
		{ day: dayKey(input.at), mapName: map },
		{
			$inc: {
				rounds: 1,
				roundSeconds: input.seconds,
				// The mean round leaves out a round nobody saw start.
				...(input.seconds > 0 ? {} : { untimedRounds: 1 }),
				[`wins.${input.winner}`]: 1,
			},
			$max: { peakPlayers: input.humans },
		},
		{ ...opts(session), upsert: true }
	);
	const winningTeam = TEAM_OF_WINNER[input.winner];
	const deltas = new Map<string, PlayerDelta>();
	let best: { steamId: string; value: number } | null = null;
	for (const p of input.players) {
		if (deltas.has(p.steamId)) {
			continue;
		}
		deltas.set(p.steamId, {
			bestLife: p.bestLife,
			rounds: 1,
			wins: p.team === winningTeam ? 1 : 0,
		});
		if (p.bestLife > 0 && (!best || p.bestLife > best.value)) {
			best = { steamId: p.steamId, value: p.bestLife };
		}
	}
	await bumpPlayers(map, input.at, deltas, session);

	const records: string[] = [];
	const big = input.humans >= MAP_RECORD_MIN_HUMANS;
	if (
		big &&
		input.winner !== "stalemate" &&
		input.seconds >= MAP_RECORD_MIN_ROUND_SECONDS &&
		(await improveRecord(
			{ at: input.at, kind: "fastest-round", map, value: input.seconds },
			session
		))
	) {
		records.push("fastest-round");
	}
	if (
		big &&
		(await improveRecord(
			{ at: input.at, kind: "longest-round", map, value: input.seconds },
			session
		))
	) {
		records.push("longest-round");
	}
	if (
		best &&
		(await improveRecord(
			{
				at: input.at,
				kind: "most-kills-life",
				map,
				steamId: best.steamId,
				value: best.value,
			},
			session
		))
	) {
		records.push("most-kills-life");
	}
	return { counted: true, records };
}

const add = (
	deltas: Map<string, PlayerDelta>,
	steamId: string,
	field: "assists" | "deaths" | "kills"
) => {
	const d = deltas.get(steamId) ?? {};
	d[field] = (d[field] ?? 0) + 1;
	deltas.set(steamId, d);
};

/** `maps.kills`: kills, deaths, assists per map, class and player; heat points. */
export async function ingestKills(
	input: { at: Date; kills: MapKillRow[]; map: string },
	session: Session
): Promise<number> {
	const map = mapKey(input.map);
	const inc: Record<string, number> = {};
	const bump = (path: string) => {
		inc[path] = (inc[path] ?? 0) + 1;
	};
	const deltas = new Map<string, PlayerDelta>();
	const heat: HeatInput[] = [];
	for (const row of input.kills) {
		const { killer, victim } = row;
		bump("deaths");
		const victimClass = tfClassName(victim.class);
		if (victimClass) {
			bump(`classes.${victimClass}.deaths`);
		}
		add(deltas, victim.steamId, "deaths");
		heat.push({ kind: "death", team: victim.team, x: victim.x, y: victim.y });
		// A suicide or a world death is a death without a kill.
		if (killer && killer.steamId !== victim.steamId) {
			bump("kills");
			const killerClass = tfClassName(killer.class);
			if (killerClass) {
				bump(`classes.${killerClass}.kills`);
			}
			add(deltas, killer.steamId, "kills");
			heat.push({ kind: "kill", team: killer.team, x: killer.x, y: killer.y });
		}
		if (
			row.assister &&
			row.assister !== victim.steamId &&
			row.assister !== killer?.steamId
		) {
			bump("assists");
			add(deltas, row.assister, "assists");
		}
	}
	await ensureMapEntry(map, input.at, session);
	await MapDayModel.updateOne(
		{ day: dayKey(input.at), mapName: map },
		{ $inc: inc },
		{ ...opts(session), upsert: true }
	);
	await bumpPlayers(map, input.at, deltas, session);
	await offerHeat(map, input.at, heat, session);
	return input.kills.length;
}

/** `maps.objective`: one capture and its heat point. */
export async function ingestObjective(
	input: { at: Date; map: string; team: number; x: number; y: number },
	session: Session
): Promise<void> {
	const map = mapKey(input.map);
	await ensureMapEntry(map, input.at, session);
	await MapDayModel.updateOne(
		{ day: dayKey(input.at), mapName: map },
		{ $inc: { captures: 1 } },
		{ ...opts(session), upsert: true }
	);
	await offerHeat(
		map,
		input.at,
		[{ kind: "capture", team: input.team, x: input.x, y: input.y }],
		session
	);
}

/** Recorded seconds of a player on a map (official servers' `maps.playtime`). */
export async function playerSecondsOn(
	map: string,
	steamId: string,
	session: Session
): Promise<number> {
	const row = await MapPlayerStatModel.findOne(
		{ mapName: mapKey(map), steamId },
		{ seconds: 1 },
		opts(session)
	).lean<{ seconds?: number }>();
	return row?.seconds ?? 0;
}
