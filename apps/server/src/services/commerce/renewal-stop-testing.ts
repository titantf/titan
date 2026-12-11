// Test-only helpers of the renewal-stop suites (never imported by the app):
// an in-memory Polar that can be taken down, and the database fixtures a
// ban needs (a user with a renewing Titan+ subscription).
import type { RenewalStop } from "@hype/db";
import {
	BanModel,
	mongoose,
	PlusSubscriptionModel,
	RenewalStopModel,
	UserModel,
} from "@hype/db";

import { banFromWebsite } from "../admin/bans";
import type { PolarRenewal, RenewalGateway } from "./renewal-stop-run";
import type { RenewalStopResult } from "./renewal-stops";
import type { ObjectId } from "./types";

export const MINUTE = 60_000;
export const DAY = 86_400_000;

/** The staff member who bans in these suites. */
export const STAFF = { id: "64b000000000000000000001", name: "Staff" };

/** In-memory Polar subscriptions, per external customer id. */
export class FakePolar implements RenewalGateway {
	/** Every call, in order: `list:<userId>` or `end:<subscriptionId>`. */
	readonly calls: string[] = [];
	/** While set, every call fails the way an unreachable Polar does. */
	down: Error | null = null;
	/** Fail only `end` for these subscription ids (one-off partial outage). */
	readonly failEnd = new Set<string>();
	/** Listed, but `end` answers "not found" (deleted at Polar in between). */
	readonly vanishOnEnd = new Set<string>();
	private readonly subs = new Map<string, PolarRenewal & { owner: string }>();

	add(owner: ObjectId | string, fields: Partial<PolarRenewal> = {}) {
		const sub = {
			cancelAtPeriodEnd: false,
			currentPeriodEnd: new Date(Date.now() + 20 * DAY),
			id: `sub_${new mongoose.Types.ObjectId().toHexString()}`,
			owner: String(owner),
			status: "active",
			...fields,
		};
		this.subs.set(sub.id, sub);
		return sub;
	}

	get(id: string) {
		return this.subs.get(id);
	}

	/** Calls that changed a subscription. */
	ends() {
		return this.calls.filter((c) => c.startsWith("end:"));
	}

	activeSubscriptions = (userId: string) => {
		this.calls.push(`list:${userId}`);
		if (this.down) {
			return Promise.reject(this.down);
		}
		return Promise.resolve(
			[...this.subs.values()]
				.filter((s) => s.owner === userId && s.status === "active")
				.map(({ owner: _owner, ...s }) => ({ ...s }))
		);
	};

	endAtPeriodEnd = (id: string) => {
		this.calls.push(`end:${id}`);
		if (this.down) {
			return Promise.reject(this.down);
		}
		if (this.failEnd.has(id)) {
			return Promise.reject(new Error(`Polar 502 on ${id}`));
		}
		const sub = this.vanishOnEnd.has(id) ? undefined : this.subs.get(id);
		if (!sub) {
			return Promise.resolve({
				currentPeriodEnd: null,
				outcome: "gone" as const,
			});
		}
		if (sub.cancelAtPeriodEnd || sub.status === "canceled") {
			return Promise.resolve({
				currentPeriodEnd: sub.currentPeriodEnd,
				outcome: "already_ending" as const,
			});
		}
		sub.cancelAtPeriodEnd = true;
		return Promise.resolve({
			currentPeriodEnd: sub.currentPeriodEnd,
			outcome: "set_to_end" as const,
		});
	};
}

let seq = 0;

/** A Better Auth user (with a SteamID) and its id. */
export async function makeBanTarget(
	fields: Record<string, unknown> = {}
): Promise<{ steamId: string; userId: ObjectId }> {
	seq += 1;
	const steamId = String(76_561_198_600_000_000n + BigInt(seq));
	const now = new Date();
	const { insertedId } = await UserModel.collection.insertOne({
		createdAt: now,
		email: `${steamId}@steam.invalid`,
		emailVerified: false,
		name: `renewal-${seq}`,
		steamId,
		updatedAt: now,
		...fields,
	});
	return { steamId, userId: insertedId as ObjectId };
}

/** The local PlusSubscription row the Polar webhook keeps for `sub`. */
export async function recordSubscription(
	userId: ObjectId,
	sub: Pick<PolarRenewal, "cancelAtPeriodEnd" | "currentPeriodEnd" | "id">
) {
	await PlusSubscriptionModel.create({
		cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
		currentPeriodEnd: sub.currentPeriodEnd,
		polarSubscriptionId: sub.id,
		status: "active",
		userId,
	});
}

/** Empty what these suites write, so each test starts from no ban and no stop. */
export async function resetRenewalFixtures() {
	await Promise.all([
		BanModel.deleteMany({}),
		PlusSubscriptionModel.deleteMany({}),
		RenewalStopModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
}

/** A stop row as read back (plain objects, the subscriptions as written). */
export type StopRow = Omit<RenewalStop, "subscriptions"> & {
	_id: ObjectId;
	subscriptions: RenewalStopResult[];
};

export const stopOf = (userId: ObjectId) =>
	RenewalStopModel.findOne({ userId }).lean<StopRow>();

export const localSubscription = (id: string) =>
	PlusSubscriptionModel.findOne({ polarSubscriptionId: id }).lean();

/** `base` plus `ms`. */
export const later = (base: Date, ms: number) => new Date(base.getTime() + ms);

/** A player with one renewing Titan+ subscription (at Polar and on record). */
export async function subscriber(
	polar: FakePolar,
	fields: Partial<PolarRenewal> = {}
) {
	const target = await makeBanTarget();
	const sub = polar.add(target.userId, fields);
	await recordSubscription(target.userId, sub);
	return { ...target, sub };
}

/** A website ban of `target` at `now`, permanent unless `expiresInDays`. */
export const banAt = (
	target: { steamId: string; userId: ObjectId },
	now: Date,
	expiresInDays?: number
) =>
	banFromWebsite(
		STAFF,
		{
			expiresInDays,
			reason: "Cheating",
			target: { id: target.userId, label: "player", steamId: target.steamId },
		},
		now
	);
