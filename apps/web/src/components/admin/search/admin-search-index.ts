// What the console search finds without asking the server (#1126): every
// staff page the viewer may open (config/admin-nav.ts) and the admin
// settings, each with the #anchor of its row so the search can jump
// straight to it and light it up (lib/reveal-anchor.ts).
import { hasRole, type Role } from "@hype/auth/role-rank";
import {
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";
import {
	BellRingIcon,
	CalendarClockIcon,
	type LucideIcon,
	MegaphoneIcon,
	ScaleIcon,
	ServerCogIcon,
	TicketIcon,
	ToggleRightIcon,
} from "lucide-react";

import { visibleAdminNavGroups } from "@/config/admin-nav";

import type { LocalEntry } from "./admin-search-match";

export interface ConsoleEntry extends LocalEntry {
	icon: LucideIcon;
}

/** The id of a feature flag's row on /admin/flags. */
export const flagAnchor = (key: string): string => `flag-${key}`;

interface AdminSetting {
	anchor: string;
	icon: LucideIcon;
	keywords: string;
	minRole: Role;
	page: string;
	sub: string;
	title: string;
}

/** Settings drawn by their own forms, with the id of the field to land on. */
const FORM_SETTINGS: AdminSetting[] = [
	{
		anchor: "global-title",
		icon: BellRingIcon,
		keywords: "alert banner notice pill right column every page",
		minRole: "admin",
		page: "/admin/alerts",
		sub: "Alerts · the card shown on every page",
		title: "Global alert",
	},
	{
		anchor: "home-title",
		icon: BellRingIcon,
		keywords: "alert banner notice home page",
		minRole: "admin",
		page: "/admin/alerts",
		sub: "Alerts · the second card on the home page",
		title: "Home alert",
	},
	{
		anchor: "promo-renown",
		icon: BellRingIcon,
		keywords: "promotion cross promo renown switch",
		minRole: "admin",
		page: "/admin/alerts",
		sub: "Alerts · cross-promotion switch",
		title: "Renown promotion",
	},
	{
		anchor: "dc-channel",
		icon: MegaphoneIcon,
		keywords: "discord announce announcement webhook embed post",
		minRole: "mod",
		page: "/admin/discord",
		sub: "Discord · post an announcement",
		title: "Discord announcement",
	},
	{
		anchor: "dc-title",
		icon: MegaphoneIcon,
		keywords: "discord announcement heading",
		minRole: "mod",
		page: "/admin/discord",
		sub: "Discord · part of the announcement",
		title: "Discord announcement title",
	},
	{
		anchor: "dc-color",
		icon: MegaphoneIcon,
		keywords: "discord embed colour bar",
		minRole: "mod",
		page: "/admin/discord",
		sub: "Discord · part of the announcement",
		title: "Discord announcement colour",
	},
	{
		anchor: "event-dates",
		icon: CalendarClockIcon,
		keywords: "end extend season pass battle pass event deadline",
		minRole: "admin",
		page: "/admin/event-dates",
		sub: "Event dates · move when something ends",
		title: "Running events, passes and seasons",
	},
	{
		anchor: "tickets-perReport",
		icon: TicketIcon,
		keywords: "reward earn approved",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Reward tickets · what a report pays",
		title: "Tickets per approved report",
	},
	{
		anchor: "tickets-perWorkshop",
		icon: TicketIcon,
		keywords: "reward earn accepted",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Reward tickets · what an item pays",
		title: "Tickets per accepted workshop item",
	},
	{
		anchor: "tickets-redeemCost",
		icon: TicketIcon,
		keywords: "cost price redeem titan plus",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Reward tickets · what one redemption costs",
		title: "Titan+ price in tickets",
	},
	{
		anchor: "tickets-redeemDays",
		icon: TicketIcon,
		keywords: "redeem titan plus length",
		minRole: "admin",
		page: "/admin/commerce/tickets",
		sub: "Reward tickets · what one redemption gives",
		title: "Titan+ days per redemption",
	},
	{
		anchor: "ban-reviews-percent",
		icon: ScaleIcon,
		keywords: "quorum share staff",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Vote rules · share of the voters one side needs",
		title: "Ban review: votes needed",
	},
	{
		anchor: "ban-reviews-minimum",
		icon: ScaleIcon,
		keywords: "quorum fewest",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Vote rules · fewest votes a side needs",
		title: "Ban review: minimum votes",
	},
	{
		anchor: "ban-reviews-reviewMinDays",
		icon: ScaleIcon,
		keywords: "length long bans",
		minRole: "root",
		page: "/admin/ban-reviews",
		sub: "Vote rules · website bans this long go to a vote",
		title: "Ban review: vote on bans from",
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
		anchor: "cfg-siteUrl",
		icon: ServerCogIcon,
		keywords: "links address domain",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server config · used in Discord links",
		title: "Site URL",
	},
	{
		anchor: "cfg-fastDlBaseUrl",
		icon: ServerCogIcon,
		keywords: "map download fast bsp",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server config · where maps are downloaded from",
		title: "FastDL base URL",
	},
	{
		anchor: "cfg-seedRoleId",
		icon: ServerCogIcon,
		keywords: "discord ping role looking for players",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server config · Discord role pinged on seed requests",
		title: "Seed role id",
	},
	{
		anchor: "cfg-seedWebhookUrl",
		icon: ServerCogIcon,
		keywords: "discord looking for players",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server config · Discord channel for seed requests",
		title: "Seed webhook",
	},
	{
		anchor: "cfg-mapRequestWebhookUrl",
		icon: ServerCogIcon,
		keywords: "discord maps",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server config · Discord channel for map requests",
		title: "Map request webhook",
	},
	{
		anchor: "cfg-patchWebhookUrl",
		icon: ServerCogIcon,
		keywords: "discord server builds updates",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server config · Discord channel for new server builds",
		title: "Patch announcement webhook",
	},
];

const CLAUSE_END = /[:.]/u;

/** The first clause of a flag's description: what it switches. */
const flagSummary = (text: string): string => text.split(CLAUSE_END)[0] ?? text;

/** Every admin setting the viewer's role may change, each with its #anchor. */
export function settingEntries(
	role: string | null | undefined
): ConsoleEntry[] {
	const forms = FORM_SETTINGS.filter((s) => hasRole(role, s.minRole)).map(
		(s) => ({
			href: `${s.page}#${s.anchor}`,
			icon: s.icon,
			keywords: `setting ${s.keywords}`,
			sub: s.sub,
			title: s.title,
		})
	);
	const flagRows = hasRole(role, "admin")
		? FEATURE_FLAG_KEYS.map((key) => ({
				href: `/admin/flags#${flagAnchor(key)}`,
				icon: ToggleRightIcon,
				keywords: `setting feature flag switch ${FEATURE_FLAGS[key].description}`,
				sub: `Feature flag · ${flagSummary(FEATURE_FLAGS[key].description)}`,
				title: key,
			}))
		: [];
	return [...forms, ...flagRows];
}

/** Every page and setting the viewer's role may open, pages first. */
export function consoleEntries(
	role: string | null | undefined,
	flags: FeatureFlags
): ConsoleEntry[] {
	const pages = visibleAdminNavGroups(role, flags).flatMap((group) =>
		group.items.map((item) => ({
			href: item.href as string,
			icon: item.icon,
			keywords: "page",
			sub: [group.title, item.description].filter(Boolean).join(" · "),
			title: item.title,
		}))
	);
	return [...pages, ...settingEntries(role)];
}
