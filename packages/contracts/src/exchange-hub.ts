// Exchange dashboard extras shared by the API server and the web app: metal
// orders (refined metal sent by Steam trade, confirmed by staff), cancelling
// a gem withdrawal, the "anyone may send me gifts" setting, and the staff
// view of promo codes.
// Money on the wire is an integer in minor units (credits in cents).
import { z } from "zod";

import { isoDateTimeSchema } from "./dates";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
export const hubIdSchema = z.string().regex(OBJECT_ID_RE, "Invalid id");

/* ------------------------------ metal orders ------------------------------ */

/** Most refined metal one order may state. */
export const METAL_ORDER_MAX_REFINED = 200;

export const metalOrderRequestSchema = z.object({
	refined: z.number().int().positive().max(METAL_ORDER_MAX_REFINED),
	want: z.enum(["gems", "credits"]),
});
export type MetalOrderRequest = z.infer<typeof metalOrderRequestSchema>;

/** `waiting` = the player said they sent metal; staff have not confirmed yet. */
export type MetalOrderState = "waiting" | "confirmed" | "closed";

export interface MetalOrder {
	/** What the player receives on confirmation: gems, or credits in cents. */
	amount: number;
	createdAt: string;
	/** A waiting order closes by itself at this time. */
	expiresAt: string;
	id: string;
	/** Why a closed order was closed (rejected, expired, cancelled). */
	note: string;
	refined: number;
	state: MetalOrderState;
	want: "gems" | "credits";
}

export interface MetalCreditPackage {
	creditsCents: number;
	refined: number;
}

/** GET /api/commerce/exchange/metal. */
export interface MetalDesk {
	creditPackages: MetalCreditPackage[];
	gemsPerRefined: number;
	/** The caller's latest confirmed or closed metal order, if any. */
	last: MetalOrder | null;
	maxRefined: number;
	/** The caller's waiting order, if any (at most one). */
	order: MetalOrder | null;
	/** Steam trade URL the metal is sent to; null when metal orders are off. */
	tradeUrl: string | null;
	ttlHours: number;
}

/** GET /api/commerce/admin/metal-orders (admin). */
export interface MetalQueueRow extends MetalOrder {
	user: {
		avatar: string;
		id: string;
		name: string;
		steamId: string;
		tradeUrl: string;
	};
}

/* --------------------------- withdrawal cancel ---------------------------- */

/**
 * POST /api/commerce/exchange/orders/:id/cancel: the player takes back a gem
 * withdrawal no staff member or trade bot has started on (#209).
 */
export const withdrawalCancelResultSchema = z.object({
	/** The caller's gems after the refund. */
	gems: z.number().int(),
	id: z.string(),
	/** Gems this call gave back: 0 when the order was already cancelled. */
	refundedGems: z.number().int(),
	/** The order was already cancelled (a repeated click or another tab). */
	replayed: z.boolean(),
});
export type WithdrawalCancelResult = z.infer<
	typeof withdrawalCancelResultSchema
>;

/* ------------------------------ gift setting ------------------------------ */

/** PUT /api/commerce/gift-setting: the explicit target state (retry-safe). */
export const giftSettingSchema = z.object({ openGifts: z.boolean() });
export interface GiftSetting {
	/** Gift-only trade offers may be opened without this player's trade URL. */
	openGifts: boolean;
}
/** GET /api/commerce/gift-setting/:userId: another player's, for the caller. */
export interface GiftAccess extends GiftSetting {
	/** Only with this player's trade URL: nothing else lets the caller in. */
	needsLink: boolean;
}

/* ---------------------------- promo codes (staff) -------------------------- */

export const COUPON_STATES = [
	"active",
	"used_up",
	"expired",
	"disabled",
] as const;
export type CouponState = (typeof COUPON_STATES)[number];

/** Orders of the staff code list (`code` uses the code index). */
export const COUPON_SORTS = ["newest", "oldest", "code"] as const;
export type CouponSort = (typeof COUPON_SORTS)[number];
export const COUPON_KINDS = ["promo", "giftcard"] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

export const couponListQuerySchema = z.object({
	kind: z.enum(COUPON_KINDS).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(25),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	q: z.string().trim().max(64).default(""),
	sort: z.enum(COUPON_SORTS).default("newest"),
	state: z.enum(COUPON_STATES).optional(),
});

const reason = z.string().trim().min(3).max(500);

/** PUT /api/commerce/admin/coupons/:id/disabled (admin). */
export const couponDisabledSchema = z.object({
	disabled: z.boolean(),
	reason,
});

/** PATCH /api/commerce/admin/coupons/:id (root): uses left and/or expiry. */
export const couponEditSchema = z
	.object({
		/** null = never expires. */
		expiresAt: isoDateTimeSchema.nullable().optional(),
		reason,
		/** The uses left on the page: refused when players redeemed since then. */
		seenUsesRemaining: z.number().int().min(0).optional(),
		usesRemaining: z.number().int().min(0).max(1_000_000).optional(),
	})
	.refine((v) => v.expiresAt !== undefined || v.usesRemaining !== undefined, {
		message: "Change the uses left or the expiry",
	});
export type CouponEditInput = z.input<typeof couponEditSchema>;

export interface AdminCoupon {
	/** Comeback code: only for players who were away this many days (0 = everyone). */
	awayDays: number;
	code: string;
	comments: string;
	createdAt: string | null;
	disabledAt: string | null;
	expiresAt: string | null;
	id: string;
	kind: string;
	reward: string;
	state: CouponState;
	/** 0 = unlimited. */
	uses: number;
	usesRemaining: number;
	/** Seconds the code was valid for when created (0 = no expiry then). */
	validSeconds: number;
}
