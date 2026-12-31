// What the console search finds without asking the server (#1126): every
// staff page the viewer may open (config/admin-nav.ts) and the admin
// settings, each with the #anchor of its row so the search can jump
// straight to it and light it up (lib/reveal-anchor.ts).
import { hasRole } from "@hype/auth/role-rank";
import {
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";
import type { SavedStaffAccess } from "@hype/contracts/staff-access";
import {
	BellRingIcon,
	CalendarClockIcon,
	CoinsIcon,
	type LucideIcon,
	MegaphoneIcon,
	MessagesSquareIcon,
	PackageCheckIcon,
	ScaleIcon,
	TagIcon,
	TicketIcon,
	ToggleRightIcon,
	TruckIcon,
} from "lucide-react";

import { pageMinRole } from "@/config/admin-access";
import { visibleAdminNavGroups } from "@/config/admin-nav";

import { EXTRA_PAGES } from "./admin-extra-pages";
import type { LocalEntry } from "./admin-search-match";
import {
	type AdminSetting,
	SERVERS_CONFIG_ENTRIES,
} from "./admin-servers-config-entries";
import { STORMS_ENTRIES } from "./admin-storms-entries";

export interface ConsoleEntry extends LocalEntry {
	icon: LucideIcon;
}

/** The id of a feature flag's row on /admin/flags. */
export const flagAnchor = (key: string): string => `flag-${key}`;

/** Settings drawn by their own forms, with the id of the field to land on. */
const FORM_SETTINGS: AdminSetting[] = [
	{
		anchor: "global-title",
		icon: BellRingIcon,
		keywords: "alert banner notice pill right column every page",
		minRole: "admin",
		page: "/admin/alerts",
		sub: "Site alerts · the card shown on every page",
		title: "Global alert",
	},
	{
		anchor: "home-title",
		icon: BellRingIcon,
		keywords: "alert banner notice home page",
		minRole: "admin",
		page: "/admin/alerts",
		sub: "Site alerts · the second card on the home page",
		title: "Home alert",
	},
	{
		anchor: "promo-renown",
		icon: BellRingIcon,
		keywords: "promotion cross promo renown switch",
		minRole: "admin",
		page: "/admin/alerts",
		sub: "Site alerts · cross-promotion switch",
		title: "Renown promotion",
	},
	{
		anchor: "dc-channel",
		icon: MegaphoneIcon,
		keywords: "discord announce announcement webhook embed post",
		minRole: "mod",
		page: "/admin/discord",
		sub: "Discord announcements · post an announcement",
		title: "Discord announcement",
	},
	{
		anchor: "dc-title",
		icon: MegaphoneIcon,
		keywords: "discord announcement heading",
		minRole: "mod",
		page: "/admin/discord",
		sub: "Discord announcements · part of the announcement",
		title: "Discord announcement title",
	},
	{
		anchor: "dc-color",
		icon: MegaphoneIcon,
		keywords: "discord embed colour bar",
		minRole: "mod",
		page: "/admin/discord",
		sub: "Discord announcements · part of the announcement",
		title: "Discord announcement colour",
	},
	{
		anchor: "event-dates",
		icon: CalendarClockIcon,
		keywords: "end extend season pass battle pass event deadline",
		minRole: "admin",
		page: "/admin/event-dates",
		sub: "Event and season dates · move when something ends",
		title: "Running events, passes and seasons",
	},
	...STORMS_ENTRIES,
	{
		anchor: "tickets-perReport",
		icon: TicketIcon,
		keywords: "reward earn approved",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Ticket rewards · what a report pays",
		title: "Tickets per approved report",
	},
	{
		anchor: "tickets-perWorkshop",
		icon: TicketIcon,
		keywords: "reward earn accepted",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Ticket rewards · what an item pays",
		title: "Tickets per accepted workshop item",
	},
	{
		anchor: "tickets-redeemCost",
		icon: TicketIcon,
		keywords: "cost price redeem titan plus",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Ticket rewards · what one redemption costs",
		title: "Titan+ price in tickets",
	},
	{
		anchor: "tickets-redeemDays",
		icon: TicketIcon,
		keywords: "redeem titan plus length",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Ticket rewards · what one redemption gives",
		title: "Titan+ days per redemption",
	},
	{
		anchor: "withdrawals-minLevel",
		icon: PackageCheckIcon,
		keywords: "lowest minimum rank",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · what a player needs",
		title: "Withdrawals: level",
	},
	{
		anchor: "withdrawals-minPlayHours",
		icon: PackageCheckIcon,
		keywords: "playtime time servers",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · what a player needs",
		title: "Withdrawals: hours played",
	},
	{
		anchor: "withdrawals-minAccountDays",
		icon: PackageCheckIcon,
		keywords: "age days joined new",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · what a player needs",
		title: "Withdrawals: account age",
	},
	{
		anchor: "withdrawals-minReputation",
		icon: PackageCheckIcon,
		keywords: "trade score rating trust",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · what a player needs",
		title: "Withdrawals: trade reputation",
	},
	{
		anchor: "withdrawals-dailyRefined",
		icon: PackageCheckIcon,
		keywords: "refined metal per day",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · refined per player per day",
		title: "Withdrawals: daily limit",
	},
	{
		anchor: "withdrawals-dailyPerLevel",
		icon: PackageCheckIcon,
		keywords: "refined metal per day grow",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · how the limit grows",
		title: "Withdrawals: extra per level",
	},
	{
		anchor: "withdrawals-dailyPerReputation",
		icon: PackageCheckIcon,
		keywords: "refined metal per day grow trade score rating",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · how the limit grows",
		title: "Withdrawals: extra per reputation point",
	},
	{
		anchor: "withdrawals-dailyMax",
		icon: PackageCheckIcon,
		keywords: "refined metal per day maximum cap",
		minRole: "admin",
		page: "/admin/trade-bot/withdrawal-rules",
		sub: "Withdrawal rules · the most per player per day",
		title: "Withdrawals: highest daily limit",
	},
	{
		anchor: "forum-archive-days",
		icon: MessagesSquareIcon,
		keywords: "old quiet threads automatic age days",
		minRole: "admin",
		page: "/admin/forum?state=archived",
		sub: "Forum · days without a reply",
		title: "Forum archive age",
	},
	{
		anchor: "ban-reviews-percent",
		icon: ScaleIcon,
		keywords: "quorum share staff",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Vote rules · share of the voters one side needs",
		title: "Ban vote: votes needed",
	},
	{
		anchor: "ban-reviews-minimum",
		icon: ScaleIcon,
		keywords: "quorum fewest",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Vote rules · fewest votes a side needs",
		title: "Ban vote: minimum votes",
	},
	{
		anchor: "ban-reviews-reviewMinDays",
		icon: ScaleIcon,
		keywords: "length long bans",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Vote rules · website bans this long go to a vote",
		title: "Ban vote: vote on bans from",
	},
	{
		anchor: "strikes-limit",
		icon: ScaleIcon,
		keywords: "strike warning three limit permanent",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Strike rules · how many strikes mean a permanent ban",
		title: "Strikes: limit",
	},
	{
		anchor: "strikes-autoBan",
		icon: ScaleIcon,
		keywords: "strike automatic permanent switch",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Strike rules · ban by itself at the limit",
		title: "Strikes: automatic ban",
	},
	{
		anchor: "hire-feePercent",
		icon: CoinsIcon,
		keywords: "hire target idle gems percent",
		minRole: "root",
		page: "/admin/progression/hire",
		sub: "Player hire · the part of what a target earned that the site keeps",
		title: "Player hire: fee",
	},
	{
		anchor: "event-fee-gems",
		icon: CoinsIcon,
		keywords: "event create cost price player gems",
		minRole: "admin",
		page: "/admin/events",
		sub: "Player events · what a player pays to create one",
		title: "Event fee",
	},
	{
		anchor: "maniac-enabled",
		icon: ToggleRightIcon,
		keywords: "most active players discord role minutes days top holders grace",
		minRole: "admin",
		page: "/admin/progression/maniacs",
		sub: "Maniac titles · switch and numbers of the most active player titles",
		title: "Maniac titles: give them",
	},
	...SERVERS_CONFIG_ENTRIES,
	{
		anchor: "v-required",
		icon: TagIcon,
		keywords: "force update optional patch build plugin",
		minRole: "root",
		page: "/admin/servers/version",
		sub: "Required version · make servers take the new build",
		title: "Force update",
	},
	{
		anchor: "rotation-enabled",
		icon: TruckIcon,
		keywords: "daily drop rotation on off switch",
		minRole: "admin",
		page: "/admin/supply/rotation",
		sub: "Supply Store · rare items added every day",
		title: "Daily drop",
	},
	{
		anchor: "rotation-minCount",
		icon: TruckIcon,
		keywords: "daily drop rotation minimum",
		minRole: "admin",
		page: "/admin/supply/rotation",
		sub: "Supply Store · daily drop",
		title: "Daily drop: fewest items",
	},
	{
		anchor: "rotation-maxCount",
		icon: TruckIcon,
		keywords: "daily drop rotation maximum",
		minRole: "admin",
		page: "/admin/supply/rotation",
		sub: "Supply Store · daily drop",
		title: "Daily drop: most items",
	},
	{
		anchor: "rotation-markupPercent",
		icon: TruckIcon,
		keywords: "daily drop price market percent",
		minRole: "admin",
		page: "/admin/supply/rotation",
		sub: "Supply Store · on top of the market price",
		title: "Daily drop: markup",
	},
	{
		anchor: "rotation-perPlayerLimit",
		icon: TruckIcon,
		keywords: "daily drop limit buy",
		minRole: "admin",
		page: "/admin/supply/rotation",
		sub: "Supply Store · how many one player may buy",
		title: "Daily drop: per player",
	},
	{
		anchor: "commerce-grant",
		icon: CoinsIcon,
		keywords: "give grant titan plus gems credits giveaway balance",
		minRole: "root",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · Titan+, gems or credits",
		title: "Give to a player",
	},
	{
		anchor: "commerce-promo",
		icon: CoinsIcon,
		keywords: "coupon code discount create",
		minRole: "root",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · a new code players can redeem",
		title: "Add promo code",
	},
	{
		anchor: "commerce-stock",
		icon: CoinsIcon,
		keywords: "exchange amount units",
		minRole: "admin",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · how many of each item are left",
		title: "Exchange stock",
	},
	{
		anchor: "commerce-deals",
		icon: CoinsIcon,
		keywords: "daily deal sale discount shop",
		minRole: "root",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · what is on sale in the shop today",
		title: "Daily shop deals",
	},
	{
		anchor: "commerce-bundles",
		icon: CoinsIcon,
		keywords: "bundle set pack shop theme discount",
		minRole: "root",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · items sold together for less",
		title: "Shop bundles",
	},
	{
		anchor: "commerce-codes",
		icon: CoinsIcon,
		keywords: "coupon code list switch off",
		minRole: "admin",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · every code, with search",
		title: "Promo codes",
	},
	{
		anchor: "commerce-vouchers",
		icon: CoinsIcon,
		keywords: "voucher discount code percent off cart end",
		minRole: "admin",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · discounts for the cart, by code or item",
		title: "Shop vouchers",
	},
	{
		anchor: "commerce-birthday",
		icon: CoinsIcon,
		keywords: "birthday gift voucher yearly present switch off",
		minRole: "root",
		page: "/admin/commerce",
		sub: "Commerce · the voucher every player gets once a year",
		title: "Birthday gift from titan.tf",
	},
	{
		anchor: "commerce-creators",
		icon: CoinsIcon,
		keywords: "creator code streamer youtuber support percent payout",
		minRole: "admin",
		page: "/admin/commerce",
		sub: "Gifts, codes and deals · who earns from sales with their code",
		title: "Creator codes",
	},
];

const CLAUSE_END = /[:.]/u;

/** The first clause of a flag's description: what it switches. */
const flagSummary = (text: string): string => text.split(CLAUSE_END)[0] ?? text;

/** Every admin setting the viewer's role may change, each with its #anchor. */
export function settingEntries(
	role: string | null | undefined,
	access?: SavedStaffAccess
): ConsoleEntry[] {
	const forms = FORM_SETTINGS.filter((s) =>
		hasRole(role, pageMinRole(s.page, s.minRole, access))
	).map((s) => ({
		href: `${s.page}#${s.anchor}`,
		icon: s.icon,
		keywords: `setting ${s.keywords}`,
		sub: s.sub,
		title: s.title,
	}));
	const flagRows = hasRole(role, "admin")
		? FEATURE_FLAG_KEYS.map((key) => ({
				href: `/admin/flags#${flagAnchor(key)}`,
				icon: ToggleRightIcon,
				keywords: `setting feature flag switch ${key} ${FEATURE_FLAGS[key].description}`,
				sub: `Site feature · ${flagSummary(FEATURE_FLAGS[key].description)}`,
				title: FEATURE_FLAGS[key].name,
			}))
		: [];
	return [...forms, ...flagRows];
}

/** Every page and setting the viewer's role may open, pages first. */
export function consoleEntries(
	role: string | null | undefined,
	flags: FeatureFlags,
	access?: SavedStaffAccess
): ConsoleEntry[] {
	const pages = visibleAdminNavGroups(role, flags, access).flatMap((group) =>
		group.items.map((item) => ({
			href: item.href as string,
			icon: item.icon,
			keywords: ["page", item.keywords].filter(Boolean).join(" "),
			sub: [group.title, item.description].filter(Boolean).join(" · "),
			title: item.title,
		}))
	);
	const extra = EXTRA_PAGES.filter((page) => hasRole(role, page.minRole)).map(
		({ minRole: _minRole, ...page }) => page
	);
	return [...pages, ...extra, ...settingEntries(role, access)];
}
