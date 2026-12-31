// Staff view of promo codes and gift-card codes: search with a state, switch a
// code off and on (admin), change the uses left and the expiry (root). Every
// change is one conditional update with its staff log row in the same
// transaction; creating codes stays in ./coupons (root).

import type {
	AdminCoupon,
	CouponKind,
	CouponSort,
	CouponState,
} from "@hype/contracts/exchange-hub";
import type { PageResult } from "@hype/contracts/pagination";
import { CouponModel, type CouponRewardType } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { rewardText } from "./coupons";
import { CommerceError } from "./errors";
import type { ObjectId } from "./types";

interface CouponRow {
	_id: ObjectId;
	awayDays?: number;
	code: string;
	comments?: string;
	createdAt?: Date;
	disabledAt?: Date | null;
	expiresAt?: Date | null;
	kind?: string;
	rewardAmount: number;
	rewardText?: string;
	rewardType: CouponRewardType;
	uses: number;
	usesRemaining: number;
	validSeconds?: number;
}

/** Off wins over expired, expired over used up (what staff need to see first). */
export function couponStateOf(
	c: Pick<CouponRow, "disabledAt" | "expiresAt" | "uses" | "usesRemaining">,
	now: Date
): CouponState {
	if (c.disabledAt) {
		return "disabled";
	}
	if (c.expiresAt && now >= c.expiresAt) {
		return "expired";
	}
	if (c.uses > 0 && c.usesRemaining <= 0) {
		return "used_up";
	}
	return "active";
}

/** Mongo filter for exactly the codes `couponStateOf` puts in `state`. */
function stateFilter(state: CouponState, now: Date): Record<string, unknown> {
	const notExpired = {
		$or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
	};
	const usedUp = { uses: { $gt: 0 }, usesRemaining: { $lte: 0 } };
	switch (state) {
		case "disabled":
			return { disabledAt: { $ne: null } };
		case "expired":
			return { disabledAt: null, expiresAt: { $lte: now } };
		case "used_up":
			return { $and: [{ disabledAt: null }, notExpired, usedUp] };
		default:
			return { $and: [{ disabledAt: null }, notExpired, { $nor: [usedUp] }] };
	}
}

export const toAdminCoupon = (c: CouponRow, now: Date): AdminCoupon => ({
	awayDays: c.awayDays ?? 0,
	code: c.code,
	comments: c.comments ?? "",
	createdAt: isoOrNull(c.createdAt),
	disabledAt: isoOrNull(c.disabledAt),
	expiresAt: isoOrNull(c.expiresAt),
	id: String(c._id),
	kind: c.kind ?? "promo",
	reward:
		c.rewardText || rewardText({ amount: c.rewardAmount, type: c.rewardType }),
	state: couponStateOf(c, now),
	uses: c.uses,
	usesRemaining: c.usesRemaining,
	validSeconds: c.validSeconds ?? 0,
});

const COUPON_ORDER: Record<CouponSort, Record<string, 1 | -1>> = {
	code: { code: 1 },
	newest: { _id: -1 },
	oldest: { _id: 1 },
};

/** Codes newest first (or `sort`); `q` matches the start of the code, any letter case. */
export async function searchCoupons(
	query: {
		kind?: CouponKind;
		limit: number;
		page: number;
		q: string;
		sort?: CouponSort;
		state?: CouponState;
	},
	now = new Date()
): Promise<PageResult<AdminCoupon>> {
	const and: Record<string, unknown>[] = [];
	if (query.q) {
		and.push({ code: { $options: "i", $regex: `^${escapeRegex(query.q)}` } });
	}
	if (query.state) {
		and.push(stateFilter(query.state, now));
	}
	if (query.kind) {
		// Old codes have no kind: they are promo codes.
		and.push(
			query.kind === "promo"
				? { kind: { $in: ["promo", null] } }
				: { kind: query.kind }
		);
	}
	const filter: Record<string, unknown> = and.length > 0 ? { $and: and } : {};
	const [rows, total] = await Promise.all([
		CouponModel.find(filter)
			.sort(COUPON_ORDER[query.sort ?? "newest"])
			.skip((query.page - 1) * query.limit)
			.limit(query.limit)
			.lean<CouponRow[]>(),
		CouponModel.countDocuments(filter),
	]);
	return pageResult(
		rows.map((c) => toAdminCoupon(c, now)),
		total,
		{ limit: query.limit, page: query.page }
	);
}

const notFound = () =>
	new CommerceError(404, "COUPON_NOT_FOUND", "This code does not exist");

/**
 * Switch a code off or on. `disabled` is the wanted state, so a repeated
 * request changes nothing (and writes no second log row).
 */
export function setCouponDisabled(
	id: string,
	disabled: boolean,
	reason: string,
	actor: StaffActor,
	now = new Date()
) {
	return withTransaction(async (session) => {
		// Only a code in the other state is touched (and logged).
		const moved = await CouponModel.findOneAndUpdate(
			{ _id: id, disabledAt: disabled ? null : { $ne: null } },
			{ $set: { disabledAt: disabled ? now : null } },
			{ returnDocument: "after", session }
		).lean<CouponRow>();
		if (moved) {
			await logStaffAction(
				actor,
				`${disabled ? "disabled" : "enabled"} coupon "${moved.code}" (${String(moved._id)}): ${reason}`,
				{ session }
			);
			return { changed: true, coupon: toAdminCoupon(moved, now) };
		}
		const current = await CouponModel.findOne({ _id: id }, null, {
			session,
		}).lean<CouponRow>();
		if (!current) {
			throw notFound();
		}
		return { changed: false, coupon: toAdminCoupon(current, now) };
	});
}

export interface CouponEdit {
	/** null = never expires; undefined = leave as it is. */
	expiresAt?: Date | null;
	reason: string;
	/** The uses left that staff saw when they typed a new number. */
	seenUsesRemaining?: number;
	usesRemaining?: number;
}

/**
 * Change the uses left and/or the expiry of a code (root: this can make a
 * spent or expired code redeemable again). The log row holds before → after.
 * Players redeem while the form is open: a new number typed on an old one is
 * refused, else the uses taken since then are given out again.
 */
export function editCoupon(
	id: string,
	edit: CouponEdit,
	actor: StaffActor,
	now = new Date()
) {
	return withTransaction(async (session) => {
		const before = await CouponModel.findOne({ _id: id }, null, {
			session,
		}).lean<CouponRow>();
		if (!before) {
			throw notFound();
		}
		const $set: Record<string, unknown> = {};
		const changes: string[] = [];
		if (edit.usesRemaining !== undefined) {
			if (before.uses === 0) {
				throw new CommerceError(
					400,
					"COUPON_UNLIMITED",
					"This code has unlimited uses, so there is no number of uses left to change"
				);
			}
			if (
				edit.seenUsesRemaining !== undefined &&
				edit.seenUsesRemaining !== before.usesRemaining
			) {
				throw new CommerceError(
					409,
					"COUPON_CHANGED",
					`The number of uses left is now ${before.usesRemaining}, not ${edit.seenUsesRemaining}. Nothing was saved. Open it again to check the number.`
				);
			}
			$set.usesRemaining = edit.usesRemaining;
			// The total never shows less than what is left.
			$set.uses = Math.max(before.uses, edit.usesRemaining);
			changes.push(
				`uses left ${before.usesRemaining}/${before.uses} → ${edit.usesRemaining}/${$set.uses}`
			);
		}
		if (edit.expiresAt !== undefined) {
			$set.expiresAt = edit.expiresAt;
			changes.push(
				`expiry ${isoOrNull(before.expiresAt) ?? "never"} → ${isoOrNull(edit.expiresAt) ?? "never"}`
			);
		}
		// Guarded on the values that were read: a redeem in between retries us.
		const after = await CouponModel.findOneAndUpdate(
			{ _id: id, usesRemaining: before.usesRemaining },
			{ $set },
			{ returnDocument: "after", session }
		).lean<CouponRow>();
		if (!after) {
			throw new CommerceError(
				409,
				"COUPON_CHANGED",
				"This code was just redeemed. Reload and try again."
			);
		}
		await logStaffAction(
			actor,
			`edited coupon "${before.code}" (${String(before._id)}): ${changes.join(", ")}; reason: ${edit.reason}`,
			{ session }
		);
		return { coupon: toAdminCoupon(after, now) };
	});
}
