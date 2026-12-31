// `session.start` / `session.end` (ARCHITECTURE.md §4.5, §5.4). The
// `ensureGamePlayer` and corroboration pre-steps run in the batch processor
// before the transaction; these handlers run inside it.
import {
	GamePlayerSocialModel,
	ProfileModel,
	ServerConnectModel,
	ServerDisconnectModel,
} from "@hype/db";
import { recordTitan3Activity } from "@hype/db/lib/member-numbers";
import { sessionEnd, sessionStart } from "@hype/game-contract";

import {
	playerJoined,
	playerLeft,
	type SessionMove,
} from "../../chat/player-lines";
import { agentTagsOnJoin } from "../../events/agent-tags";
import { noteLauncher, noteLoading } from "../../player-return/join";
import { endInterest } from "../../servers/interested/ends";
import { noteSeen } from "../../servers/party/seen";
import { countryCode, isKnownCountryCode } from "../../stats/countries";
import { welcomeOnJoin } from "../../welcome-boost/give";
import { carriedPlay } from "./play-run";
import { closePresence, openPresence } from "./presence";
import { type EventCtx, registerEvent } from "./registry";
import type { ClientSession } from "./types";

/**
 * The name a player joins with is their Steam name; legacy titan wrote it on
 * every connect (`titan/query.sp:55`). An in-game `!name` lasts one visit, so
 * its `players.name` must not stay on the site after a rejoin. Same rule as
 * `players.name`: the newest by occurredAt wins, so a replay never goes back.
 */
async function syncJoinName(
	steamId: string,
	name: string,
	occurredAt: Date,
	session: ClientSession
): Promise<boolean> {
	const clean = name.trim();
	if (!clean) {
		return false;
	}
	const social = await GamePlayerSocialModel.findOne(
		{ steamId },
		{ nameUpdatedAt: 1 },
		{ session }
	).lean<{ nameUpdatedAt?: Date | null }>();
	if (
		social?.nameUpdatedAt &&
		social.nameUpdatedAt.getTime() > occurredAt.getTime()
	) {
		return false;
	}
	const res = await ProfileModel.updateOne(
		{ name: { $ne: clean }, steamId },
		{ $set: { name: clean } },
		{ session }
	);
	await GamePlayerSocialModel.updateOne(
		{ steamId },
		{ $set: { nameUpdatedAt: occurredAt } },
		{ session }
	);
	return res.modifiedCount === 1;
}

/**
 * The country a session starts from, when the profile must change to it (its
 * ISO2 code). Null when the server could not tell the country, or when the
 * profile has the same one, also under an old spelling ("Germany" is "DE").
 */
function joinCountry(
	stored: string | null | undefined,
	sent: string | undefined
): string | null {
	const code = (sent ?? "").trim().toUpperCase();
	return isKnownCountryCode(code) && countryCode(stored) !== code ? code : null;
}

/** The start or end of a session, for the chat's join and leave lines. */
const moveOf = (ctx: EventCtx, sessionId: string): SessionMove => ({
	at: ctx.occurredAt,
	lateMs: ctx.receivedAt.getTime() - ctx.occurredAt.getTime(),
	server: ctx.server,
	sessionId,
	steamId: ctx.steamId as string,
});

export function registerSessions(): void {
	registerEvent(sessionStart, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		if (payload.sessionId !== ctx.eventId || ctx.sessionId !== ctx.eventId) {
			ctx.reject(
				"INVALID_PAYLOAD",
				"session.start: sessionId must be the event's own id"
			);
		}
		const { userId } = ctx;
		if (!userId) {
			return ctx.reject("PROFILE_NOT_FOUND");
		}
		// First, before this join is recorded: it must not count as the
		// player's last game (#1716).
		await welcomeOnJoin(ctx, { steamId, userId }, session);
		// Before the older session is closed at this start (#319).
		const carried = await carriedPlay(
			{ occurredAt: ctx.occurredAt, sessionId: payload.sessionId, steamId },
			session
		);
		const open = await openPresence(
			{
				carriedSeconds: carried.seconds,
				install: ctx.install,
				map: payload.map,
				name: payload.name,
				occurredAt: ctx.occurredAt,
				server: ctx.server,
				sessionId: payload.sessionId,
				steamId,
				userId,
			},
			session,
			ctx.receivedAt
		);
		const [join] = await ServerConnectModel.create(
			[
				{
					createdAt: ctx.occurredAt,
					ip: ctx.server.address,
					map: payload.map,
					server: ctx.server.name,
					serverId: ctx.server._id,
					sessionId: payload.sessionId,
					steamId,
					userId: ctx.userId,
				},
			],
			{ session }
		);
		// A game on a Titan server: the player's first Titan 3 activity and
		// number (#967), once this event is committed.
		ctx.afterCommit(async () => {
			await recordTitan3Activity(userId, ctx.occurredAt);
		});
		ctx.afterCommit(() => noteLauncher(join?._id, userId, ctx.occurredAt));
		ctx.afterCommit(() =>
			agentTagsOnJoin({
				at: ctx.occurredAt,
				server: ctx.server,
				steamId,
				userId,
			})
		);
		// A replayed start that a newer session already superseded must not
		// overwrite the player's current status.
		if (!open) {
			return { userId: String(ctx.userId) };
		}
		ctx.afterCommit(() => playerJoined(moveOf(ctx, payload.sessionId)));
		ctx.afterCommit(() => endInterest(steamId, ctx.occurredAt));
		ctx.afterCommit(() => noteSeen({ steamId }, ctx.occurredAt));
		const country = joinCountry(ctx.profile?.country, payload.country);
		await ProfileModel.updateOne(
			{ steamId },
			{
				$set: {
					...(country ? { country } : {}),
					lastPlayedAt: ctx.occurredAt,
					serverIp: ctx.server.address,
					status: ctx.server.name,
				},
			},
			{ session }
		);
		const renamed = await syncJoinName(
			steamId,
			payload.name,
			ctx.occurredAt,
			session
		);
		if (renamed || carried.changed || country) {
			ctx.touch(steamId, "profile");
		}
		return { userId: String(ctx.userId) };
	});

	registerEvent(sessionEnd, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		if (payload.sessionId !== ctx.sessionId) {
			ctx.reject(
				"INVALID_PAYLOAD",
				"session.end: sessionId must be the envelope's session"
			);
		}
		await closePresence(
			ctx.install,
			payload.sessionId,
			ctx.occurredAt,
			session
		);
		await ServerDisconnectModel.create(
			[
				{
					createdAt: ctx.occurredAt,
					hostname: ctx.server.name,
					ip: ctx.server.address,
					map: payload.map,
					name: ctx.profile?.name ?? "",
					reason: payload.reason,
					server: ctx.server.name,
					serverId: ctx.server._id,
					sessionTime: payload.sessionSeconds,
					steamId,
					userId: ctx.userId ?? undefined,
				},
			],
			{ session }
		);
		await ProfileModel.updateOne(
			{ serverIp: ctx.server.address, steamId },
			{ $set: { lastPlayedAt: ctx.occurredAt, serverIp: "", status: "" } },
			{ session }
		);
		ctx.afterCommit(() =>
			noteLoading({
				endedAt: ctx.occurredAt,
				entered: payload.entered,
				loadSeconds: payload.loadSeconds,
				sessionId: payload.sessionId,
				sessionSeconds: payload.sessionSeconds,
				steamId,
			})
		);
		ctx.afterCommit(() =>
			playerLeft(moveOf(ctx, payload.sessionId), payload.reason ?? "")
		);
		ctx.afterCommit(() => endInterest(steamId, ctx.occurredAt));
		ctx.afterCommit(() => noteSeen({ steamId }, ctx.occurredAt));
		return {};
	});
}
