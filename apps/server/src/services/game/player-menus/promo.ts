// `!promo <code>` (titantf/titan#1954): what a promo or gift card code gives,
// then a confirm that uses it through the website's own service. Creator codes
// and the list of used codes stay on the website.
import { CouponClaimModel, CouponModel, type CouponRewardType } from "@hype/db";

import { conflict, HttpError, notFound } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import {
	type CouponReward,
	parseCouponReward,
	redeemCoupon,
} from "../../commerce/coupons";
import { isLifetime } from "../../commerce/plus";
import { getProfileByUserId } from "../../commerce/users";
import { plainCredits, plainGems } from "../../market/trade-post-text";
import type { ObjectId } from "../core/types";
import type { MenuPlayer, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Promo codes";
const CODE_TITLE = `${TITLE} -> Your code`;
const SITE = "/promotions";
const FIND = "find:";

/**
 * The website's limit (routes/commerce/shop.ts), on the same counter. A look
 * counts like a try: else this menu would be a free way to guess codes.
 */
const TRY_LIMIT = { key: "commerce.redeem", max: 10, windowMs: 60_000 };
const TOO_FAST = "You tried too many codes. Try again in a minute.";

/** The plugin cuts what a player typed to this many bytes. */
const TYPED_BYTES = 58;
const USE_RE = /^use:([0-9a-f]{24})$/;

/** One answer for every code that does not work: which codes exist is not told. */
const NOT_USABLE =
	"This code does not work. Check how you typed it: capital letters count. Codes can also end or run out.";
const USED = "You already used this code. It works once per account.";
const FOR_LIFE = "You have Titan+ for life, so this code adds nothing for you.";

interface CouponRow {
	_id: ObjectId;
	awayDays?: number;
	disabledAt?: Date | null;
	expiresAt?: Date | null;
	rewardAmount: number;
	rewardType: CouponRewardType;
	uses: number;
	usesRemaining: number;
}

interface Found {
	/** The one the website would redeem now; null when there is none. */
	coupon: CouponRow | null;
	/** The player used this code before. */
	used: boolean;
}

function giftText({ amount, type }: CouponReward): string {
	switch (type) {
		case "gems":
			return plainGems(amount);
		case "credits":
			return `${plainCredits(amount)} in credits`;
		default:
			return `${amount} ${amount === 1 ? "month" : "months"} of Titan+`;
	}
}

const rewardOf = ({ rewardAmount, rewardType }: CouponRow): CouponReward => ({
	amount: rewardAmount,
	type: rewardType,
});

/** Counts one try; false when the player has none left. */
async function mayTry({ actor }: MenuPlayer): Promise<boolean> {
	const { count } = await hitMongo(
		`${TRY_LIMIT.key}:u:${actor.id}`,
		TRY_LIMIT.windowMs
	);
	return count <= TRY_LIMIT.max;
}

const isOpen = (row: CouponRow, now: Date) =>
	!row.disabledAt &&
	(!row.expiresAt || now < row.expiresAt) &&
	(row.uses === 0 || row.usesRemaining > 0);

/** Reads only. Old codes can have several rows: same order as `redeemCoupon`. */
async function findCode({ userId }: MenuPlayer, code: string): Promise<Found> {
	const now = new Date();
	const rows = await CouponModel.find(
		{ code, validFrom: { $lte: now } },
		{
			awayDays: 1,
			disabledAt: 1,
			expiresAt: 1,
			rewardAmount: 1,
			rewardType: 1,
			uses: 1,
			usesRemaining: 1,
		}
	)
		.sort({ _id: 1 })
		.lean<CouponRow[]>();
	const claims = await CouponClaimModel.find(
		{ couponId: { $in: rows.map(({ _id }) => _id) }, userId },
		{ couponId: 1 }
	).lean<{ couponId: ObjectId }[]>();
	const claimed = new Set(claims.map(({ couponId }) => String(couponId)));
	const coupon = rows.find(
		(row) => isOpen(row, now) && !claimed.has(String(row._id))
	);
	return { coupon: coupon ?? null, used: claimed.size > 0 };
}

/* --------------------------------- pages ---------------------------------- */

const firstPage = (): MenuScreen => ({
	rows: [],
	site: SITE,
	text: [
		"Type /promo and your code in chat, for example: /promo CODE",
		"With / in front, other players do not see your code.",
		"You see what it gives before you use it. Capital letters count.",
	],
	title: TITLE,
});

const messagePage = (...text: string[]): MenuScreen => ({
	rows: [],
	site: SITE,
	text,
	title: CODE_TITLE,
});

/** Titan+ for life can not get longer: `redeemCoupon` refuses the code. */
async function addsNothing(
	{ userId }: MenuPlayer,
	{ rewardType }: CouponRow
): Promise<boolean> {
	if (rewardType !== "plus") {
		return false;
	}
	const { plusUntil } = await getProfileByUserId(userId);
	return isLifetime(plusUntil);
}

async function codePage(player: MenuPlayer, code: string): Promise<MenuScreen> {
	if (Buffer.byteLength(code) >= TYPED_BYTES) {
		return messagePage("Too long for chat. Use this code on our website.");
	}
	if (!(await mayTry(player))) {
		return messagePage(TOO_FAST);
	}
	const typed = `Code: ${code}`;
	const { coupon, used } = await findCode(player, code);
	if (!coupon) {
		return messagePage(typed, used ? USED : NOT_USABLE);
	}
	const gift = giftText(rewardOf(coupon));
	if (await addsNothing(player, coupon)) {
		return messagePage(typed, `It gives you ${gift}.`, FOR_LIFE);
	}
	const { awayDays = 0 } = coupon;
	return {
		rows: [
			{
				confirm: `You get ${gift}. Use this code now?`,
				id: `use:${String(coupon._id)}`,
				kind: "act",
				text: "Use this code",
				yes: "Use it",
			},
		],
		site: SITE,
		text: [
			typed,
			`It gives you ${gift}.`,
			awayDays > 0
				? `Only for players who come back after ${awayDays} days or more.`
				: "",
			"It works once per account.",
		],
		title: CODE_TITLE,
	};
}

/* ----------------------------------- use ---------------------------------- */

const codeOf = (page: string) =>
	page.startsWith(FIND) ? page.slice(FIND.length).trim() : "";

/**
 * `couponId` is what the player confirmed. When an old code has a second row,
 * a repeated confirm still names the first one, so it is refused here.
 */
async function redeem(player: MenuPlayer, code: string, couponId: string) {
	if (!(await mayTry(player))) {
		throw new HttpError(429, "RATE_LIMITED", TOO_FAST);
	}
	const { coupon, used } = await findCode(player, code);
	if (!coupon) {
		throw used
			? new HttpError(409, "ALREADY_USED", USED)
			: notFound(NOT_USABLE);
	}
	if (String(coupon._id) !== couponId) {
		throw conflict("This code changed. Look at what it gives now.");
	}
	const { reward } = await redeemCoupon(player.userId, code);
	// What the service says it gave, in the words of this menu.
	const given = parseCouponReward(reward);
	const hint =
		given?.type === "plus" ? " Reconnect if you do not see it yet." : "";
	return {
		message: `Code used: ${given ? giftText(given) : reward}.${hint}`,
		page: "",
	};
}

export const promoMenu: PlayerMenu = {
	act: (player, { action, page }) => {
		const [, couponId] = USE_RE.exec(action) ?? [];
		const code = codeOf(page);
		if (!(couponId && code)) {
			throw notFound("That is no longer there.");
		}
		return redeem(player, code, couponId);
	},
	finds: true,
	screen: async (player, page) => {
		const code = codeOf(page);
		if (code) {
			return await codePage(player, code);
		}
		if (page !== "" && !page.startsWith(FIND)) {
			throw notFound();
		}
		return firstPage();
	},
};
