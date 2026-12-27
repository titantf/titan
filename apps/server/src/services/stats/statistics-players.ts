// "Players" tiles of the statistics overview: played, new and returning
// players in the last 24 hours, week, month and year, and the players who
// were on the website in those windows.
//
// Played: every player whose newest play falls in the window. A play is the
// profile's `lastPlayedAt` (a game server sets it at every session start and
// end; the legacy import fills it from `lastplayed`) or a session in the
// session log (`server_disconnects`). Returning: played in the window and
// joined before it. When no play is recorded in the last year, no server has
// reported yet: `played` and `returning` are null and the page hides them
// instead of showing zeros.
import type { StatisticsData, WindowCounts } from "@hype/contracts/stats";
import { ProfileModel, ServerDisconnectModel } from "@hype/db";

import { inTurn } from "../../lib/in-turn";
import { WINDOWS } from "./formulas";
import { since } from "./statistics-series";

type Players = StatisticsData["overview"]["players"];
type PlayerWindow = keyof WindowCounts;

const PLAYER_WINDOWS: Record<PlayerWindow, number> = {
	"1M": WINDOWS["1M"],
	"1w": WINDOWS["1w"],
	"1y": WINDOWS["1y"],
	"24h": WINDOWS["24h"],
};
const PLAYER_WINDOW_KEYS = Object.keys(PLAYER_WINDOWS) as PlayerWindow[];
const LONGEST: PlayerWindow = "1y";

async function perWindow(
	fn: (seconds: number) => Promise<number>
): Promise<WindowCounts> {
	const entries = await Promise.all(
		PLAYER_WINDOW_KEYS.map(async (k) => [k, await fn(PLAYER_WINDOWS[k])])
	);
	return Object.fromEntries(entries) as WindowCounts;
}

type PlayedRow = Record<
	`played_${PlayerWindow}` | `back_${PlayerWindow}`,
	number
>;

/** One pass over the last year: each player's newest play and join date. */
async function playedRow(): Promise<PlayedRow | undefined> {
	const now = Date.now();
	const start = (k: PlayerWindow) => new Date(now - PLAYER_WINDOWS[k] * 1000);
	const inWindow = (k: PlayerWindow) => ({ $gt: ["$at", start(k)] });
	const sums: Record<string, unknown> = {};
	for (const k of PLAYER_WINDOW_KEYS) {
		sums[`played_${k}`] = { $sum: { $cond: [inWindow(k), 1, 0] } };
		sums[`back_${k}`] = {
			$sum: {
				$cond: [
					{ $and: [inWindow(k), { $not: [{ $gt: ["$joinedAt", start(k)] }] }] },
					1,
					0,
				],
			},
		};
	}
	const yearAgo = start(LONGEST);
	const [row] = await ProfileModel.aggregate<PlayedRow>([
		{ $match: { lastPlayedAt: { $gt: yearAgo } } },
		{ $project: { _id: 0, at: "$lastPlayedAt", steamId: 1 } },
		{
			$unionWith: {
				coll: ServerDisconnectModel.collection.collectionName,
				pipeline: [
					{ $match: { createdAt: { $gt: yearAgo } } },
					{ $project: { _id: 0, at: "$createdAt", steamId: 1 } },
				],
			},
		},
		{ $group: { _id: "$steamId", at: { $max: "$at" } } },
		{
			$lookup: {
				as: "profile",
				foreignField: "steamId",
				from: ProfileModel.collection.collectionName,
				localField: "_id",
				pipeline: [{ $project: { _id: 0, joinedAt: 1 } }],
			},
		},
		// A player with no profile row has no known join date: not new.
		{ $set: { joinedAt: { $first: "$profile.joinedAt" } } },
		{ $group: { _id: null, ...sums } },
	]);
	return row;
}

/** The "Players" and "Logged in" window counts of the overview. */
export async function playerWindows(): Promise<{
	loggedIn: WindowCounts;
	players: Players;
}> {
	const [row, fresh, loggedIn] = await inTurn([
		playedRow,
		() =>
			perWindow((s) =>
				ProfileModel.countDocuments(since("joinedAt", s)).exec()
			),
		() =>
			perWindow((s) =>
				ProfileModel.countDocuments(since("lastSeenWebAt", s)).exec()
			),
	]);
	const pick = (prefix: "played" | "back") =>
		Object.fromEntries(
			PLAYER_WINDOW_KEYS.map((k) => [k, row?.[`${prefix}_${k}`] ?? 0])
		) as WindowCounts;
	const anyPlay = (row?.[`played_${LONGEST}`] ?? 0) > 0;
	return {
		loggedIn,
		players: {
			new: fresh,
			played: anyPlay ? pick("played") : null,
			returning: anyPlay ? pick("back") : null,
		},
	};
}
