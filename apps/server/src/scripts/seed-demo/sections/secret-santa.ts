// Secret Santa: one event taken to a chosen stage, with players in every
// state, so each stage view of /secret-santa can be opened in the real app.
//
//   SEED_SANTA_STAGE=open bun run db:seed:demo            (first seed; default "wrap")
//   cd apps/server && bun src/scripts/seed-secret-santa.ts --stage open   (rebuild later)
//
// Stages: upcoming, signup, confirm, wrap, final, waiting, open, done, cancelled.
// Players act through the real API (sign up, confirm, wrap, chat, open); the
// stage boundaries are crossed the way production crosses them (the match,
// deadline and delivery steps of the jobs), after moving the event's schedule
// around the real clock, which has no API. Play time and level come from the
// game servers in production, so they are written with the models.
//
// The demo catalogue tops out at $99.00, far under the default minimum
// ($270.00, "about 1 refined"), so the demo event uses DEMO_MIN_CENTS.
import {
	ProfileModel,
	SecretSantaBanModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaMessageModel,
	SecretSantaParcelModel,
	SecretSantaThreadModel,
	ServerPlaytimeModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { grantItems } from "../../../services/inventory";
import type { EventDoc } from "../../../services/secret-santa/common";
import { SANTA_BLOCKED_FUNCTION_RE } from "../../../services/secret-santa/common";
import { runDeadline } from "../../../services/secret-santa/deadline";
import { autoDeliver } from "../../../services/secret-santa/delivery";
import { runMatch } from "../../../services/secret-santa/matching";
import { noticeOpen } from "../../../services/secret-santa/notices";
import { returnParcel } from "../../../services/secret-santa/parcels";
import type { FixtureStage } from "../../../services/secret-santa/stage-fixture";
import {
	FIXTURE_STAGES,
	isFixtureStage,
	scheduleForStage,
} from "../../../services/secret-santa/stage-fixture";
import type { Seeder, SeedUser } from "../context";

export type SeedSantaStage = FixtureStage | "cancelled";
export const SEED_SANTA_STAGES: readonly SeedSantaStage[] = [
	...FIXTURE_STAGES,
	"cancelled",
];

/** Per-item minimum of the demo event: $5.00 (see the note at the top). */
export const DEMO_MIN_CENTS = 500;
const REASON = "Demo seed";
const WISHES = [
	"Anything loud. A battle call would make my week.",
	"I collect trails. Surprise me with one I do not have.",
	"Something for my Medic loadout, please.",
	"No wishes, I like surprises.",
	"A chest to open on Christmas morning.",
	"Paints or dyes, any colour but pink.",
	"A reaction for my ubercharge would be perfect.",
	"Whatever you would keep for yourself.",
	"Something festive!",
];
const LIKES = [
	"Battle Call",
	"Trail",
	"Medic Cry",
	"Chest",
	"Name Dye",
	"Ubercharge Reaction",
	"Emote",
	"REM",
	"Passive",
];
const PAPERS = ["kraft", "candy", "pine", "frost", "tartan"] as const;

const eventYear = () => new Date().getUTCFullYear();
const loadEvent = () =>
	SecretSantaEventModel.findOne({ year: eventYear() }).lean<EventDoc>();

/** Remove the demo event; wrapped items go back to their givers first. */
export async function resetSanta(): Promise<void> {
	const wrapped = await SecretSantaParcelModel.find(
		{ state: "wrapped" },
		{ _id: 1 }
	).lean();
	for (const { _id } of wrapped) {
		await withTransaction((session) =>
			returnParcel(_id, "cancelled", new Date(), session)
		);
	}
	await Promise.all([
		SecretSantaBanModel.deleteMany({}),
		SecretSantaEntryModel.deleteMany({}),
		SecretSantaEventModel.deleteMany({}),
		SecretSantaMessageModel.deleteMany({}),
		SecretSantaParcelModel.deleteMany({}),
		SecretSantaThreadModel.deleteMany({}),
	]);
}

async function moveTo(stage: FixtureStage): Promise<void> {
	await SecretSantaEventModel.updateOne(
		{ year: eventYear() },
		{ $set: scheduleForStage(stage, new Date()) }
	);
}

/** Level 12+ and 20 hours played (game-sourced in production). */
async function makeEligible(users: SeedUser[]): Promise<void> {
	for (const u of users) {
		await ProfileModel.updateOne(
			{ score: { $lt: 12_000 }, userId: u.id },
			{ $set: { score: 12_000 } }
		);
		await ServerPlaytimeModel.updateOne(
			{ steamId: u.steamId },
			{ $max: { total: 20 * 3600 }, $setOnInsert: { userId: u.id } },
			{ upsert: true }
		);
	}
}

/** Give `user` two fresh copies of catalogue items worth more than the minimum; returns the row ids. */
async function giftItems(user: SeedUser, index: number): Promise<string[]> {
	const items = await StoreItemModel.find(
		{
			function: { $not: SANTA_BLOCKED_FUNCTION_RE },
			price: { $gt: DEMO_MIN_CENTS },
		},
		{ _id: 1 }
	)
		.sort({ price: -1, _id: 1 })
		.limit(12)
		.lean();
	if (items.length === 0) {
		throw new Error("No catalogue item is worth more than the demo minimum");
	}
	const owner = { steamId: user.steamId, userId: user.id };
	const rows: string[] = [];
	for (const offset of [0, 5]) {
		const item = items[(index * 2 + offset) % items.length];
		if (item) {
			// Gift stock comes from the player's own drops: history records it so.
			const granted = await grantItems(owner, item._id, 1, undefined, {
				cause: { origin: "drop" },
			});
			rows.push(...granted.map(String));
		}
	}
	return rows;
}

/**
 * Build the event at `stage`. Players (seed users with role "user", in key
 * order): 1 to 8 sign up; 8 does not confirm (dropped); 1 to 6 wrap a gift,
 * 7 gives nothing (grinch after the deadline); 9 never signs up; 10 is made
 * too new to join. On opening day players 1 and 2 have opened their parcel.
 */
export async function buildSanta(
	s: Seeder,
	stage: SeedSantaStage
): Promise<void> {
	const run = Date.now();
	const root = s.user("root");
	const players = s.players.slice(0, 8);
	const key = (label: string) => ({ key: `santa:${run}:${label}` });
	const act = (
		user: SeedUser,
		method: string,
		path: string,
		body: unknown,
		label: string
	) =>
		s.call(
			user,
			method,
			`/secret-santa${path}`,
			body,
			key(`${user.key}:${label}`)
		);
	const first: FixtureStage = stage === "upcoming" ? "upcoming" : "signup";
	const times = scheduleForStage(first, new Date());
	await act(
		root,
		"POST",
		"/admin/events",
		{
			...Object.fromEntries(
				Object.entries(times).map(([k, v]) => [k, v.toISOString()])
			),
			reason: REASON,
			year: eventYear(),
		},
		"create"
	);
	await act(
		root,
		"PATCH",
		"/admin/minimum",
		{ minItemValueCents: DEMO_MIN_CENTS, reason: REASON },
		"minimum"
	);
	await makeEligible(s.players.slice(0, 9));
	const tooNew = s.players.at(9);
	if (tooNew) {
		await ProfileModel.updateOne(
			{ userId: tooNew.id },
			{ $set: { score: 6200 } }
		);
	}
	if (stage === "upcoming") {
		return;
	}
	for (const [i, player] of players.entries()) {
		await act(
			player,
			"PUT",
			"/entry",
			{
				likes: [
					{ kind: "category", value: LIKES[i % LIKES.length] },
					{ kind: "category", value: LIKES[(i + 3) % LIKES.length] },
				],
				wish: WISHES[i % WISHES.length],
			},
			"join"
		);
	}
	if (stage === "signup") {
		return;
	}
	await moveTo("confirm");
	// At the confirm stage the last two have not pressed "I'm in" yet.
	const confirmed = players.slice(0, stage === "confirm" ? 6 : 7);
	for (const player of confirmed) {
		await act(player, "POST", "/entry/confirm", undefined, "confirm");
	}
	if (stage === "confirm") {
		return;
	}
	await moveTo("wrap");
	const event = await loadEvent();
	if (!event) {
		throw new Error("The demo event is missing");
	}
	await runMatch(event._id, new Date());
	// At the wrap stage only the first three have wrapped; later, all but player 7.
	const givers = confirmed.slice(
		0,
		stage === "wrap" || stage === "cancelled" ? 3 : 6
	);
	for (const [i, player] of givers.entries()) {
		await act(
			player,
			"PUT",
			"/gift",
			{
				card: `Merry Christmas from a fellow Titan. Hope this is your kind of ${LIKES[i % LIKES.length]?.toLowerCase()}.`,
				items: await giftItems(player, i),
				paper: PAPERS[i % PAPERS.length],
			},
			"wrap"
		);
	}
	await seedChats(s, confirmed.slice(0, 3), key);
	if (stage === "wrap") {
		return;
	}
	if (stage === "cancelled") {
		await act(
			root,
			"POST",
			"/admin/cancel",
			{ reason: "Demo: cancelled by staff" },
			"cancel"
		);
		return;
	}
	await moveTo("final");
	await runDeadline(event._id, new Date());
	if (stage === "final") {
		return;
	}
	await moveTo("waiting");
	if (stage === "waiting") {
		return;
	}
	await moveTo("open");
	const live = await loadEvent();
	if (live) {
		await noticeOpen(live, new Date());
	}
	for (const player of givers.slice(0, 2)) {
		await act(player, "POST", "/parcel/open", undefined, "open");
	}
	if (stage === "open") {
		return;
	}
	await moveTo("done");
	await autoDeliver(event._id, new Date());
}

/** A few lines in the chats of the first players (both directions). */
async function seedChats(
	s: Seeder,
	users: SeedUser[],
	key: (label: string) => { key: string }
): Promise<void> {
	for (const user of users) {
		const state = await s.call<{
			viewer: { threads: { id: string; role: string }[] } | null;
		}>(user, "GET", "/secret-santa/state");
		for (const thread of state.viewer?.threads ?? []) {
			const text =
				thread.role === "santa"
					? "Hello! Anything you really do not want?"
					: "Hi Santa! Anything but pink paint, thank you.";
			await s.attempt(
				user,
				"POST",
				`/secret-santa/threads/${thread.id}/messages`,
				{ text },
				key(`${user.key}:chat:${thread.id}`)
			);
		}
	}
}

/** The seed section: the stage comes from SEED_SANTA_STAGE (default "wrap"). */
export async function seedSecretSanta(s: Seeder): Promise<void> {
	const wanted = process.env.SEED_SANTA_STAGE ?? "wrap";
	const stage: SeedSantaStage =
		wanted === "cancelled" || isFixtureStage(wanted) ? wanted : "wrap";
	await resetSanta();
	await buildSanta(s, stage);
	s.log(`secret santa: event at stage "${stage}"`);
}
