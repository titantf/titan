// What the anti-cheat (StAC) saw a player do, as game/server/stac-watch.py on
// the server's host reports it (#2911). Kept for staff on the player's page and
// told once in the staff tickets channel as the titan.tf bot: one alert per
// player and server until 6 hours pass without a detection, and one more when
// a kind comes in that staff were not told about.
//
// Nothing here bans anyone: a bad connection can look like a cheat.
import { AnticheatDetectionModel, mongoose, UserModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import {
	ANTICHEAT_DETECTION_LABELS,
	type AnticheatDetectionKind,
	type AnticheatDetectionsBody,
} from "@hype/game-contract";

import { absoluteSiteUrl } from "../../../lib/site";
import { cardMessage } from "../../discord-feeds/card";
import { type PostDeps, postToFeed } from "../../discord-feeds/post";
import { discordText } from "../../discord-feeds/text";
import type { GameServerCtx } from "../core/types";

const ORANGE = 0xf5_9e_0b;
/** This long without a detection, and the next one is a new case. */
const QUIET_MS = 6 * 60 * 60_000;

type SeenBy = Pick<GameServerCtx, "_id" | "name">;

/** An `anticheat_detections` row as the services read it. */
export interface AnticheatDetectionLean {
	_id: mongoose.Types.ObjectId;
	alerted: string[];
	counts: Record<string, number>;
	firstAt: Date;
	lagging: Record<string, number>;
	lastAt: Date;
	name: string;
	serverName: string;
	steamId: string;
	userId: mongoose.Types.ObjectId | null;
}

/** The kinds of a row with their label, most frequent first. */
export const detectionKinds = (
	row: Pick<AnticheatDetectionLean, "counts" | "lagging">
) =>
	Object.entries(row.counts)
		.map(([kind, count]) => ({
			count,
			label: ANTICHEAT_DETECTION_LABELS[kind as AnticheatDetectionKind] ?? kind,
			lagging: row.lagging[kind] ?? 0,
		}))
		.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

/** Adds a report to the player's open row, or opens one. */
async function keep(
	server: SeenBy,
	report: AnticheatDetectionsBody
): Promise<AnticheatDetectionLean> {
	const at = new Date(report.at * 1000);
	const who = { serverId: server._id, steamId: report.steamId };
	const open = await AnticheatDetectionModel.findOne({
		...who,
		lastAt: { $gte: new Date(at.getTime() - QUIET_MS) },
	})
		.sort({ lastAt: -1 })
		.lean<AnticheatDetectionLean>();
	if (open) {
		const added = await AnticheatDetectionModel.findOneAndUpdate(
			// The same report again (the host got no answer) is not counted twice.
			{ _id: open._id, lastAt: { $lt: at } },
			{
				$inc: Object.fromEntries(
					report.kinds.flatMap(({ count, kind, lagging }) => [
						[`counts.${kind}`, count],
						[`lagging.${kind}`, lagging],
					])
				),
				$set: { lastAt: at, name: report.name },
			},
			{ returnDocument: "after" }
		).lean<AnticheatDetectionLean>();
		return added ?? open;
	}
	const user = await UserModel.findOne({ steamId: report.steamId })
		.select({ _id: 1 })
		.lean();
	const row = {
		_id: new mongoose.Types.ObjectId(),
		alerted: [],
		counts: Object.fromEntries(report.kinds.map((k) => [k.kind, k.count])),
		firstAt: at,
		lagging: Object.fromEntries(report.kinds.map((k) => [k.kind, k.lagging])),
		lastAt: at,
		name: report.name,
		serverName: server.name,
		steamId: report.steamId,
		userId: user?._id ?? null,
	};
	try {
		await AnticheatDetectionModel.create({ ...row, serverId: server._id });
		return row;
	} catch (error) {
		// Two requests with the same report at once: the other one opened it.
		const first = isDuplicateKeyError(error)
			? await AnticheatDetectionModel.findOne({
					...who,
					firstAt: at,
				}).lean<AnticheatDetectionLean>()
			: null;
		if (!first) {
			throw error;
		}
		return first;
	}
}

/** The Discord message about a row, sent to staff only. */
export function detectionMessage(
	row: AnticheatDetectionLean
): Record<string, unknown> {
	const kinds = detectionKinds(row).map(({ count, label, lagging }) => {
		const bad = lagging
			? ` (${lagging === count ? "all" : lagging} with a bad connection)`
			: "";
		return `- ${label}: ${count}${bad}`;
	});
	const profile = absoluteSiteUrl(`/u/${row.steamId}`);
	const page = row.userId
		? `/admin/users/${String(row.userId)}/moderation`
		: `/admin/users/steam/${row.steamId}`;
	return cardMessage({
		author: row.serverName,
		color: ORANGE,
		description: [
			`**Player:** [${discordText(row.name, 200) || row.steamId}](${profile}) (${row.steamId})`,
			...kinds,
			"",
			"Nobody was banned. Watch the player before you decide.",
		].join("\n"),
		timestamp: row.lastAt,
		title: "The anti-cheat detected a player",
		url: page,
	});
}

/** Keeps one report and tells staff when it is news. `off`: nowhere to tell them. */
export async function recordDetections(
	server: SeenBy,
	report: AnticheatDetectionsBody,
	deps: PostDeps = {}
): Promise<"known" | "off" | "told"> {
	const row = await keep(server, report);
	const news = Object.keys(row.counts)
		.filter((kind) => !row.alerted.includes(kind))
		.sort();
	if (news.length === 0) {
		return "known";
	}
	const posted = await postToFeed(
		"tickets",
		`anticheat:${String(row._id)}:${news.join("+")}`,
		detectionMessage(row),
		{},
		deps
	);
	if (posted === "off") {
		return "off";
	}
	await AnticheatDetectionModel.updateOne(
		{ _id: row._id },
		{ $addToSet: { alerted: { $each: news } } }
	);
	return "told";
}
