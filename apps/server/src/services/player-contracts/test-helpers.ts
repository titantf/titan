// Shared fixtures of the player contract test files: law modules, a design,
// qualified players and the money checks every end state must pass
// (pool = payouts + refunds + escrow left, and the ledger agrees).
import { expect } from "bun:test";

import type { PlayerContractCreateInput } from "@hype/contracts/player-contracts";
import {
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
} from "@hype/db";

import type { StaffActor } from "../admin/logs";
import { clearCatalogCache } from "./catalog";
import { LEDGER_REASONS } from "./money";

export const DAY = 86_400_000;
type Id = mongoose.Types.ObjectId;

/**
 * Law modules as the old table has them: `special` is parameter help text
 * ("Optional" on kill and damage, "-" on heal), plus one contract meta code.
 * `stun` is allowlisted but not seeded.
 */
export async function seedLaw() {
	clearCatalogCache();
	const rows = await LawModuleModel.insertMany([
		{ code: "kill", description: "Kill an enemy", special: "Optional" },
		{ code: "damage", description: "Deal damage", special: "Optional" },
		{ code: "heal", description: "Heal", special: "-" },
		{ code: "finish_job", description: "Finish a contract" },
	]);
	return new Map(rows.map((r) => [r.code, r._id as Id]));
}

/** A valid design: 10 kills as Soldier and 2,000 damage, $20 x 3 slots. */
export function design(
	over: Partial<PlayerContractCreateInput> = {}
): PlayerContractCreateInput {
	return {
		description:
			"Rocket practice for <b>soldiers</b>, see https://spam.example.com",
		durationDays: 7,
		name: "Rocket Practice",
		rewardCents: 2000,
		runLimitHours: 24,
		slots: 3,
		tasks: [
			{
				classes: ["soldier"],
				code: "kill",
				gamemodes: [],
				goal: 10,
				maps: [],
				teams: [],
			},
			{
				classes: [],
				code: "damage",
				gamemodes: [],
				goal: 2000,
				maps: [],
				teams: [],
			},
		],
		...over,
	};
}

/** Level (score is level x 1,000 XP below 25), account age and credits of a profile. */
export async function qualify(
	filter: { steamId: string } | { userId: Id },
	opts: { credits?: number; days?: number; level?: number } = {}
): Promise<Id> {
	const profile = await ProfileModel.findOneAndUpdate(
		filter,
		{
			$set: {
				credits: opts.credits ?? 0,
				joinedAt: new Date(Date.now() - (opts.days ?? 30) * DAY),
				score: (opts.level ?? 20) * 1000,
			},
		},
		{ returnDocument: "after" }
	).lean();
	if (!profile) {
		throw new Error("qualify: no profile");
	}
	return profile.userId as Id;
}

let seq = 0;

/** A profile of its own (route tests: no game session). */
export async function makeProfile(
	opts: { credits?: number; days?: number; level?: number } = {}
): Promise<{ steamId: string; userId: Id }> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	await ProfileModel.create({ name: `Player ${seq}`, steamId, userId });
	await qualify({ userId }, opts);
	return { steamId, userId };
}

export const STAFF: StaffActor = {
	id: new mongoose.Types.ObjectId().toString(),
	name: "Moderator",
	steamId: "76561198000009999",
};

export async function creditsOf(userId: Id): Promise<number> {
	return (
		(await ProfileModel.findOne({ userId }, { credits: 1 }).lean())?.credits ??
		0
	);
}

async function ledger(pcId: Id, reason: string): Promise<number> {
	const rows = await LedgerEntryModel.find(
		{ reason, refId: String(pcId), refType: "PlayerContract" },
		{ delta: 1 }
	).lean();
	return rows.reduce((n, r) => n + r.delta, 0);
}

/**
 * The money of `pcId` adds up: pool = payouts + refunds + escrow left, the
 * escrow never went below zero, and the ledger rows match the document.
 */
export async function expectBalanced(pcId: Id) {
	const pc = await PlayerContractModel.findById(pcId).lean();
	if (!pc) {
		throw new Error("expectBalanced: no contract");
	}
	const payouts = await PlayerContractPayoutModel.find({
		playerContractId: pcId,
	}).lean();
	const paid = payouts.reduce((n, p) => n + p.cents, 0);
	expect(pc.escrowCents).toBeGreaterThanOrEqual(0);
	expect(paid).toBe(pc.paidCents);
	expect(pc.completions).toBe(payouts.length);
	expect(pc.poolCents).toBe(pc.paidCents + pc.refundedCents + pc.escrowCents);
	// "0 -": a pool of 0 is 0, not -0.
	expect(await ledger(pcId, LEDGER_REASONS.fund)).toBe(0 - pc.poolCents);
	expect(await ledger(pcId, LEDGER_REASONS.fee)).toBe(-pc.feeCents);
	expect(await ledger(pcId, LEDGER_REASONS.payout)).toBe(paid);
	expect(await ledger(pcId, LEDGER_REASONS.refund)).toBe(
		pc.refundedCents + pc.feeRefundedCents
	);
	return pc;
}
