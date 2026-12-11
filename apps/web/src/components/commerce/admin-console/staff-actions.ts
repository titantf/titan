// The root-only grant forms of the staff console (edit.php), in display order.
import type { FieldSpec } from "./staff-fields";

export const COUPONS_KEY = ["commerce", "admin", "coupons"] as const;

export interface StaffAction {
	description: string;
	endpoint: string;
	/** Sent with every request of this form. */
	extra?: Record<string, unknown>;
	fields: FieldSpec[];
	/** Query refreshed after a success. */
	invalidates?: readonly string[];
	submit: string;
	title: string;
}

const STEAM_ID: FieldSpec = { label: "Steam ID", name: "steamId" };
const GEMS: FieldSpec = { kind: "integer", label: "Gems", name: "amount" };

export const STAFF_ACTIONS: StaffAction[] = [
	{
		description:
			"Records the payment, extends Titan+ (first-time subscribers get +1 month) and notifies the player.",
		endpoint: "/api/commerce/admin/plus",
		fields: [
			{
				label: "Steam ID (any format)",
				name: "steamId",
				placeholder: "STEAM_0:1:123 / [U:1:246] / 7656…",
			},
			{ kind: "integer", label: "Months", name: "months" },
			{
				kind: "dollars",
				label: "Amount paid (SG$)",
				name: "amountCents",
				placeholder: "2.29",
			},
		],
		submit: "Grant Titan Plus",
		title: "New Titan Plus subscriber",
	},
	{
		description: "Creates a delivered 'Buy Gems' order and credits the gems.",
		endpoint: "/api/commerce/admin/gems",
		fields: [STEAM_ID, GEMS],
		submit: "Add gems",
		title: "Add gems",
	},
	{
		description:
			"Creates a delivered 'Buy Credits' order and credits the wallet.",
		endpoint: "/api/commerce/admin/credits",
		fields: [
			STEAM_ID,
			{
				kind: "dollars",
				label: "Credits ($)",
				name: "amountCents",
				placeholder: "10.00",
			},
		],
		submit: "Add credits",
		title: "Add credits",
	},
	{
		description: "Gems from a promotion ('Promotion Reward' notification).",
		endpoint: "/api/commerce/admin/gems",
		extra: { giveaway: true },
		fields: [STEAM_ID, GEMS],
		submit: "Give gems",
		title: "Giveaway gems",
	},
	{
		description:
			"Reward: '400 Gems', '$1000' or '3 Month(s) Titan Plus'. Valid = seconds (0 = never expires). Uses 0 = unlimited.",
		endpoint: "/api/commerce/admin/coupons",
		fields: [
			{ label: "Code", name: "code" },
			{ kind: "integer", label: "Valid (seconds)", name: "validSeconds" },
			{ label: "Reward", name: "rewardText", placeholder: "400 Gems" },
			{ kind: "integer", label: "Uses", name: "uses" },
			{ label: "Comments", name: "comments" },
		],
		invalidates: COUPONS_KEY,
		submit: "Add promo code",
		title: "Add promo code",
	},
];
