import { aPriorContract, priorContract } from "@hype/contracts/contract-ranks";
import type { MedalProgress } from "@hype/contracts/medal-progress";

import {
	ADVENT_STEPS,
	CARD_SET_LEVELS,
	CARD_SETS,
	CHALLENGE_SETS,
	CONTRACT_RANKS,
	CONTRIBUTOR_COMMITS,
	DONOR_CENTS,
	kitMedal,
	SANTA_STEPS,
	type SantaStep,
	YEAR_STEPS,
} from "@/components/badges-3d/medal-kit";
import { formatMoney, formatNumberFull } from "@/lib/format";

import {
	group,
	type Medal,
	type MedalGroup,
	type MedalSources,
} from "./medal-types";

/*
 * The medal families of titan#769, one section each: contributor and donor
 * levels, years with Titan, the Smissmas advent and Secret Santa medals,
 * campaigns, contract ranks and trading card sets (#207). Drawn from medal-kit.ts (2D and the 3D
 * models), earned from GET /api/medals/progress.
 */

/** A kit medal as a collection medal; `id` is the key with a dash. */
function kit(
	key: string,
	earned: boolean,
	how: string,
	detail: string | null,
	number: number | null = null
): Medal {
	const medal = kitMedal(key);
	const family = key.split(":")[0] as Medal["family"];
	return {
		art: { key, kind: "family", number },
		detail: earned ? detail : null,
		earned,
		family,
		how,
		id: key.replace(":", "-"),
		model: key,
		name: medal?.name ?? key,
		...(number === null ? {} : { number }),
	};
}

const plural = (n: number, one: string, many: string) =>
	`${formatNumberFull(n)} ${n === 1 ? one : many}`;

const dollars = (cents: number) =>
	formatMoney(cents / 100, "USD", { decimals: cents % 100 === 0 ? 0 : 2 });

function contributorGroup(p: MedalProgress | null): MedalGroup {
	const commits = p?.commits ?? 0;
	return group(
		"contributor",
		"Contributor",
		"Your commits or your accepted pull requests in Titan's public code on GitHub, whichever is more. Link your GitHub account in Settings.",
		CONTRIBUTOR_COMMITS.map((need, i) =>
			kit(
				`contributor:${i + 1}`,
				commits >= need,
				need === 1
					? "Get a commit or a pull request into Titan's public code on GitHub."
					: `Get ${formatNumberFull(need)} commits or pull requests into Titan's public code on GitHub.`,
				`${plural(commits, "commit or pull request", "commits or pull requests")} so far`
			)
		)
	);
}

function donorGroup(p: MedalProgress | null, tierOnly: boolean): MedalGroup {
	const cents = p?.donatedCents ?? 0;
	// Someone else's total is only known to its tier.
	const given = tierOnly
		? `${dollars(cents)} or more given`
		: `${dollars(cents)} given so far`;
	return group(
		"donor",
		"Donor",
		"Everything you've given in US dollars: Titan Plus and other payments, and items given to the trade bot.",
		DONOR_CENTS.map((need, i) =>
			kit(
				`donor:${i + 1}`,
				cents >= need,
				`Give ${dollars(need)} in total.`,
				given
			)
		)
	);
}

function yearsGroup(years: number | null): MedalGroup {
	const have = years ?? 0;
	return group(
		"years",
		"Years with Titan",
		"Counted from when you joined: your account here, or your Titan 2 join date if that is earlier.",
		YEAR_STEPS.map((step) =>
			kit(
				`years:${step}`,
				have >= step,
				`Be on Titan for ${plural(step, "year", "years")}.`,
				`${plural(have, "year", "years")} with Titan`,
				step
			)
		)
	);
}

const ADVENT_HOW: Record<number, string> = {
	1: "Open a door of the Smissmas Advent Calendar.",
	12: "Open 12 doors of the Advent Calendar in one Smissmas.",
	25: "Open all 25 doors of the Advent Calendar in one Smissmas.",
};

function smissmasGroup(p: MedalProgress | null): MedalGroup {
	const years = p?.advent ?? [];
	return group(
		"smissmas",
		"Smissmas",
		"The Advent Calendar on the home page, every December: the year you first did it is struck on the medal.",
		ADVENT_STEPS.map((need) => {
			const first = years.find((y) => y.doors >= need) ?? null;
			return kit(
				`smissmas:${need}`,
				first !== null,
				ADVENT_HOW[need] ?? "",
				first
					? `Smissmas ${first.year}, ${plural(first.doors, "door", "doors")}`
					: null,
				first?.year ?? null
			);
		})
	);
}

const SANTA_HOW: Record<SantaStep, string> = {
	gave: "Wrap a gift for the player you're matched with, and have it opened.",
	joined: "Sign up for Secret Santa.",
	opened: "Open the gift your Secret Santa wrapped for you.",
};

function santaGroup(p: MedalProgress | null): MedalGroup {
	return group(
		"secret-santa",
		"Secret Santa",
		"Titan's gift swap each Smissmas: the year is struck on the medal.",
		SANTA_STEPS.map((step) => {
			const year = p?.santa[step] ?? null;
			return kit(
				`secret-santa:${step}`,
				year !== null,
				SANTA_HOW[step],
				year ? `Secret Santa ${year}` : null,
				year
			);
		})
	);
}

function challengesGroup(p: MedalProgress | null): MedalGroup {
	const sets = p?.challengeSets ?? 0;
	return group(
		"challenges",
		"Campaigns",
		"A campaign counts when every contract in it is done.",
		CHALLENGE_SETS.map((need) =>
			kit(
				`challenges:${need}`,
				sets >= need,
				need === 1
					? "Finish every contract in a campaign."
					: `Finish every contract in ${formatNumberFull(need)} campaigns.`,
				`${plural(sets, "campaign", "campaigns")} finished`
			)
		)
	);
}

function contractsGroup(p: MedalProgress | null): MedalGroup {
	const cleared = new Set(p?.contractRanks ?? []);
	return group(
		"contracts",
		"Contract ranks",
		"Class contracts, one medal per rank: finish a contract of that rank.",
		CONTRACT_RANKS.map((rank) =>
			kit(
				`contracts:${rank}`,
				cleared.has(rank),
				`Finish ${aPriorContract(rank)}.`,
				`${priorContract(rank)} finished`
			)
		)
	);
}

/** One badge per card series, a level for each set of it crafted. */
function cardSetGroup(p: MedalProgress | null): MedalGroup {
	const crafted = new Map(
		(p?.cardSets ?? []).map((s) => [s.series, s.crafted])
	);
	return group(
		"card-set",
		"Card sets",
		"One badge per trading card series. Crafting its full set earns it, and crafting the set again levels it up, five times in all.",
		Object.entries(CARD_SETS).flatMap(([series, name]) => {
			const sets = crafted.get(Number(series)) ?? 0;
			return CARD_SET_LEVELS.map((need) =>
				kit(
					`card-set:${series}-${need}`,
					sets >= need,
					need === 1
						? `Craft the full ${name} card set.`
						: `Craft the full ${name} card set ${need} times.`,
					`Crafted ${plural(sets, "time", "times")} so far`
				)
			);
		})
	);
}

/** The family sections, in the collection's order. */
export function familyGroups(sources: MedalSources): MedalGroup[] {
	const p = sources.progress;
	return [
		yearsGroup(sources.years),
		contributorGroup(p),
		donorGroup(p, Boolean(sources.tierOnly)),
		challengesGroup(p),
		contractsGroup(p),
		cardSetGroup(p),
		smissmasGroup(p),
		santaGroup(p),
	];
}
