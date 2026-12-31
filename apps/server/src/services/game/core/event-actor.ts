// The acting player of an event (ARCHITECTURE.md §5.4, §11.4): presence of
// the session it names and the player's profile, created on first sight.
import type { EventEnvelope } from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import { ensureGamePlayer, findGameProfile } from "./players";
import { restorePlayingOn } from "./presence";
import { checkCorroboration, checkSupersede } from "./presence-admission";
import { checkPresence } from "./presence-checks";
import type { GameProfile } from "./types";

/**
 * Presence and the acting player's profile (§5.4, §11.4). `session.start`
 * runs the corroboration check and `ensureGamePlayer` as pre-steps.
 */
export async function resolveActor(
	b: BatchState,
	env: EventEnvelope,
	payload: unknown,
	occurredAt: Date,
	seenAt: Date
): Promise<GameProfile | null> {
	const { steamId } = env;
	if (!steamId) {
		return null;
	}
	if (env.type === "session.start") {
		await checkSupersede(b.server, steamId, occurredAt, b.receivedAt);
		await checkCorroboration(b.server, steamId, occurredAt, b.receivedAt, {
			batchPlayers: b.batchPlayers,
			firstSeenAt: seenAt,
		});
		const { name } = payload as { name?: unknown };
		const result = await ensureGamePlayer(
			b.server,
			steamId,
			typeof name === "string" ? name : "",
			b.receivedAt
		);
		return result.profile;
	}
	// Both are one read, and neither needs the other's answer (#1459).
	const [reopened, found] = await Promise.all([
		checkPresence(b.install, steamId, env.sessionId, occurredAt, b.receivedAt),
		findGameProfile(steamId),
	]);
	let existing = found;
	if (reopened) {
		await restorePlayingOn(b.server, steamId, b.receivedAt);
		existing = await findGameProfile(steamId);
	}
	if (existing) {
		return existing;
	}
	const ensured = await ensureGamePlayer(b.server, steamId, "", b.receivedAt);
	return ensured.profile;
}
