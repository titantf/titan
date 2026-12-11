// Fort Fortune (`@hype/contracts/fortune-catalog`, apps/server/src/services/fortune).
//
// One board per player holds the game's own coins (a closed currency: never
// in the wallet, never bought, sent or exchanged), the spin tank, the Ubers,
// the map being built and at most one pending attack or raid. Every write to
// a board is conditional on its version `v`, inside a transaction, so two
// parallel requests cannot spend the same spins or coins or resolve one
// pending action twice. A resolved action inserts a FortuneHit row unique on
// the pending action's id: an action resolves once.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const landmarkSchema = new Schema(
	{
		/** Hit by an attack: must be repaired before its next stage. */
		damaged: { default: false, type: Boolean },
		stage: { default: 0, type: Number },
	},
	{ _id: false }
);

/**
 * An attack or raid won by a spin, played before the next spin. The raid's
 * crates are committed (and their coins taken out of the target's stash)
 * when it starts, so nothing the player does later can change them.
 */
const pendingSchema = new Schema(
	{
		bet: { required: true, type: Number },
		/** Raid only: coins in each crate, by spot (shuffled by the server). */
		crates: { default: () => [], type: [Number] },
		expiresAt: { required: true, type: Date },
		/** The exactly-once key of the action's resolution. */
		id: { required: true, type: Schema.Types.ObjectId },
		/** `attack` or `raid`. */
		kind: { required: true, type: String },
		/** Raid only: spots opened so far, in order. */
		opened: { default: () => [], type: [Number] },
		startedAt: { required: true, type: Date },
		/** Raid only: what the target could lose when it started (the header). */
		stash: { default: 0, type: Number },
		/** User id of the target. */
		targetId: { required: true, type: Schema.Types.ObjectId },
	},
	{ _id: false }
);

const fortuneBoardSchema = new Schema(
	{
		/** UTC day of the last daily check-in, `YYYY-MM-DD`. */
		checkInDay: { default: "", type: String },
		coins: { default: 0, type: Number },
		/** The first spin: a player is protected from attacks for a while after it. */
		firstSpinAt: { default: null, type: Date },
		/** Hits on this player not yet seen. */
		hitsUnread: { default: 0, type: Number },
		/** The last attack or raid on this player (the server's pick rests them). */
		lastHitAt: { default: null, type: Date },
		/** The last spin: players idle for long are not attacked or raided. */
		lastSpinAt: { default: null, type: Date },
		/** The landmarks of the map being built, first to fifth. */
		landmarks: { default: () => [], type: [landmarkSchema] },
		/** The map being built (0 based; a finished game stays on the last one). */
		mapIndex: { default: 0, type: Number },
		/** Maps finished (XP is paid once per map). */
		mapsDone: { default: 0, type: Number },
		pending: { default: null, type: pendingSchema },
		/** Ubers held. */
		shields: { default: 0, type: Number },
		/** Spins stored at `spinsAt` (regen is derived from the server clock). */
		spins: { default: 0, type: Number },
		spinsAt: { required: true, type: Date },
		/** Landmark stages built in total (stored for the leaderboard). */
		stars: { default: 0, type: Number },
		steamId: { required: true, type: String },
		userId: { required: true, type: Schema.Types.ObjectId },
		/** Version: every board write matches and bumps it. */
		v: { default: 0, type: Number },
	},
	{ collection: "fortune_boards", timestamps: true, versionKey: false }
);
fortuneBoardSchema.index({ userId: 1 }, { unique: true });
fortuneBoardSchema.index({ steamId: 1 }, { unique: true });
fortuneBoardSchema.index({ stars: -1, _id: 1 });
fortuneBoardSchema.index({ lastSpinAt: -1 });
fortuneBoardSchema.index({ "pending.expiresAt": 1 }, { sparse: true });

export const FortuneBoardModel = defineModel(
	"FortuneBoard",
	fortuneBoardSchema
);
export type FortuneBoard = InferSchemaType<typeof fortuneBoardSchema>;

/**
 * One attack or raid that landed on a player: their hits log, the revenge
 * list, the per-target cooldown and the raid caps (coins taken per pair and
 * UTC day, per attacker and UTC week) are read from these rows.
 */
const fortuneHitSchema = new Schema(
	{
		attackerId: { required: true, type: Schema.Types.ObjectId },
		/** An Uber absorbed the attack. */
		blocked: { default: false, type: Boolean },
		/** Coins the target lost (raids only; attacks take none). */
		coinsLost: { default: 0, type: Number },
		createdAt: { default: Date.now, immutable: true, type: Date },
		/** UTC day, `YYYY-MM-DD`. */
		day: { required: true, type: String },
		/** `attack` or `raid`. */
		kind: { required: true, type: String },
		/** Attack only. */
		landmarkId: { default: null, type: String },
		mapId: { required: true, type: String },
		/** The pending action this row resolved (unique: an action resolves once). */
		pendingId: { required: true, type: Schema.Types.ObjectId },
		/** When the target answered it with an attack of their own. */
		revengedAt: { default: null, type: Date },
		targetId: { required: true, type: Schema.Types.ObjectId },
		/** Monday of the UTC week, `YYYY-MM-DD`. */
		week: { required: true, type: String },
	},
	{ collection: "fortune_hits", versionKey: false }
);
fortuneHitSchema.index({ pendingId: 1 }, { unique: true });
fortuneHitSchema.index({ targetId: 1, createdAt: -1, _id: -1 });
fortuneHitSchema.index({ attackerId: 1, createdAt: -1 });
fortuneHitSchema.index({ attackerId: 1, week: 1, kind: 1 });

export const FortuneHitModel = defineModel("FortuneHit", fortuneHitSchema);
export type FortuneHitRow = InferSchemaType<typeof fortuneHitSchema>;
