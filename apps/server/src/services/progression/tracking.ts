// The tracked list of the website (#748, `/api/progression/tracking`): the
// same list the in-game side panel draws (../game/challenges-contracts/
// player-tracking), with a name, progress and rewards for every item. Every
// change runs through the game's own handlers in a site action, so the game
// gets it at once through the `tracking` section.
import type {
	PlayerTracking,
	TrackedItem,
	TrackedItemRef,
} from "@hype/contracts/player-tracking";
import {
	ChallengeModel,
	mongoose,
	ProfileModel,
	UserChallengeModel,
} from "@hype/db";
import { TRACK_MAX } from "@hype/game-contract";

import {
	orderTracking,
	readTracking,
	setAutoTrack,
	setTracked,
} from "../game/challenges-contracts/player-tracking";
import { runSiteAction } from "../game/core/site-ctx";
import { buildHub } from "./hub/hub";
import { trackedCard } from "./tracked-card";

type Id = mongoose.Types.ObjectId;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

async function challengeItems(
	ids: string[]
): Promise<Map<string, TrackedItem>> {
	const rows = await UserChallengeModel.find(
		{ _id: { $in: ids.map(oid) } },
		{ challengeId: 1, progress: 1 }
	).lean<{ _id: Id; challengeId: Id; progress?: number }[]>();
	const challenges = await ChallengeModel.find(
		{ _id: { $in: rows.map((r) => r.challengeId) } },
		{ name: 1, points: 1 }
	).lean<{ _id: Id; name: string; points?: number }[]>();
	const byId = new Map(challenges.map((c) => [String(c._id), c]));
	const out = new Map<string, TrackedItem>();
	for (const row of rows) {
		const c = byId.get(String(row.challengeId));
		out.set(String(row._id), {
			expiresAt: null,
			goal: Math.max(0, Math.floor(c?.points ?? 0)),
			href: "/contracts/campaign",
			id: String(row._id),
			kind: "challenge",
			name: c?.name ?? "Campaign goal",
			progress: Math.max(0, Math.floor(row.progress ?? 0)),
			rewards: [],
		});
	}
	return out;
}

/** The signed-in player's tracked list with names and progress. */
export async function trackingOf(userId: string): Promise<PlayerTracking> {
	const id = oid(userId);
	const profile = await ProfileModel.findOne({ userId: id }, { steamId: 1 })
		.lean<{ steamId?: string | null }>()
		.exec();
	const t = await readTracking(id, profile?.steamId ?? null);
	const [hub, challenges] = await Promise.all([
		buildHub(userId),
		challengeItems(
			t.items.filter((i) => i.kind === "challenge").map((i) => i.id)
		),
	]);
	const cards = new Map(hub.contracts.map((c) => [`${c.kind}:${c.id}`, c]));
	const items = t.items.flatMap((ref): TrackedItem[] => {
		if (ref.kind === "team") {
			const team = {
				expiresAt: null,
				goal: 0,
				href: "/contracts",
				name: "Team Contract",
				progress: 0,
				rewards: [],
			};
			return [{ ...ref, ...team }];
		}
		if (ref.kind === "challenge") {
			const item = challenges.get(ref.id);
			return item ? [item] : [];
		}
		const card =
			ref.kind === "quest"
				? cards.get(`quest:${ref.id}`)
				: hub.contracts.find((c) => c.id === ref.id && c.kind !== "quest");
		return card ? [trackedCard(ref, card)] : [];
	});
	return { autoTrack: t.autoTrack, items, max: TRACK_MAX };
}

const action = (userId: string, type: string) => ({
	ledgerRef: { id: oid(userId), type: "PlayerTracking" },
	type: `site.tracking.${type}`,
	userId,
});

/** Track or untrack one item (`TRACK_LIMIT` when the list is full). */
export async function trackItem(
	userId: string,
	ref: TrackedItemRef,
	tracked: boolean
): Promise<void> {
	await runSiteAction(action(userId, "set"), (ctx) =>
		setTracked(ctx, ref, tracked)
	);
}

export async function orderItems(
	userId: string,
	items: TrackedItemRef[]
): Promise<void> {
	await runSiteAction(action(userId, "order"), (ctx) =>
		orderTracking(ctx, items)
	);
}

export async function setAutoTrackOf(
	userId: string,
	autoTrack: boolean
): Promise<void> {
	await runSiteAction(action(userId, "prefs"), (ctx) =>
		setAutoTrack(ctx, autoTrack)
	);
}
