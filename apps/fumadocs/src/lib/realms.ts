import type { LucideIcon } from "lucide-react";
import {
	Braces,
	Coins,
	Dices,
	Gavel,
	LifeBuoy,
	Rocket,
	Scale,
	Server,
	Trophy,
	Users,
} from "lucide-react";

import { docsRoute } from "./shared";

/**
 * The docs realms: the top-level folders of `content/docs` that are Fumadocs
 * root folders (`"root": true` in their meta.json). Each one has its own
 * colour, `--<slug>-color` in `src/app/realms.css`, which becomes the docs
 * primary colour while the reader is inside it.
 */
export interface Realm {
	description: string;
	icon: LucideIcon;
	slug: string;
	title: string;
}

export const realms = [
	{
		description: "What titan.tf is, levels and in-game settings.",
		icon: Rocket,
		slug: "getting-started",
		title: "Getting started",
	},
	{
		description: "Our game servers and sponsored servers.",
		icon: Server,
		slug: "servers",
		title: "Servers",
	},
	{
		description:
			"Shop, inventory, chests, market, trading, gifts and Titan Plus.",
		icon: Coins,
		slug: "economy",
		title: "Economy",
	},
	{
		description: "Coinflips, jackpot, lottery, Break the Safe and giveaways.",
		icon: Dices,
		slug: "casino",
		title: "Casino",
	},
	{
		description: "Dailies, quests, challenges and the battle pass.",
		icon: Trophy,
		slug: "progression",
		title: "Progression",
	},
	{
		description: "Events, workshop, votes, LFG, chat, emotes and couples.",
		icon: Users,
		slug: "community",
		title: "Community",
	},
	{
		description: "FAQ, reporting, downloads, apps and applications.",
		icon: LifeBuoy,
		slug: "help",
		title: "Help center",
	},
	{
		description: "The rules overview and gamemode rules.",
		icon: Gavel,
		slug: "rules",
		title: "Rules",
	},
	{
		description: "Community rules, terms of service and privacy policy.",
		icon: Scale,
		slug: "legal",
		title: "Legal",
	},
	{
		description: "The REST API behind the website and apps.",
		icon: Braces,
		slug: "api",
		title: "API",
	},
] as const satisfies readonly Realm[];

export type RealmSlug = (typeof realms)[number]["slug"];

const realmSlugs: ReadonlySet<string> = new Set(realms.map(({ slug }) => slug));

/** Where the query string or the fragment of a path starts. */
const queryOrFragment = /[?#]/u;

export function isRealmSlug(value: string | undefined): value is RealmSlug {
	return value !== undefined && realmSlugs.has(value);
}

/** The registry entry of a realm slug, or undefined. */
export function getRealm(slug: string | undefined): Realm | undefined {
	return realms.find((realm) => realm.slug === slug);
}

/**
 * The realm a docs page belongs to.
 *
 * Takes either a URL path (`/docs/casino/jackpot`, query and hash allowed) or
 * the page slugs relative to `/docs` (`["casino", "jackpot"]`). Returns
 * undefined for `/docs` itself, for paths outside `/docs` and for pages whose
 * first segment is not a realm.
 */
export function realmOf(
	pathOrSlugs: string | readonly string[] | undefined
): RealmSlug | undefined {
	if (pathOrSlugs === undefined) {
		return;
	}
	let first: string | undefined;
	if (typeof pathOrSlugs === "string") {
		const [path = ""] = pathOrSlugs.split(queryOrFragment, 1);
		const segments = path.split("/").filter(Boolean);
		const [root = "", realm] = segments;
		if (`/${root}` !== docsRoute) {
			return;
		}
		first = realm;
	} else {
		[first] = pathOrSlugs;
	}
	return isRealmSlug(first) ? first : undefined;
}
