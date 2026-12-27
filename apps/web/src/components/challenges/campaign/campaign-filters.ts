// The filters and the sort of the campaign contracts (#1686): what the address
// says, which campaigns that leaves, how many each option would show, and the
// order. Pure: the page only draws what this answers. Every fact comes from
// the hub's answer. It has no difficulty, party size or Titan+ rule for a
// campaign, and pays rewards by itself, so there are no filters for those.
import { plainText } from "@hype/contracts/colour-codes";
import { HUB_CLASSES } from "@hype/contracts/contracts-hub-view";

import type { FilterFacet } from "@/components/site/filter-controls";

import { searchHub, visibleSteps } from "../hub-search";
import type { Hub, HubCategory, HubChallenge, HubSet } from "../types";
import { facetName, PLUS_REWARD } from "./campaign-filter-words";
import {
	type CampaignGroup,
	endsSoon,
	groupsOf,
	inShow,
	SHOW_CHOICES,
	type ShowChoice,
	showOf,
} from "./campaign-model";
import {
	CAMPAIGN_SORTS,
	CAMPAIGN_STATUSES,
	type CampaignSort,
	rewardsOf,
	rewardType,
	sortGroups,
	sortsFor,
	statusOf,
} from "./campaign-sort";

/** The filters with a list of values, in the order of the bar. */
export const CAMPAIGN_FACETS = [
	"group",
	"mode",
	"map",
	"cls",
	"reward",
	"status",
] as const;
export type CampaignFacet = (typeof CAMPAIGN_FACETS)[number];

/** These have to fit one and the same step, not two steps of a campaign. */
const STEP_FACETS = ["mode", "map", "cls"] as const;
type StepFacet = (typeof STEP_FACETS)[number];

export interface CampaignFilters extends Record<CampaignFacet, string> {
	q: string;
	show: ShowChoice;
	/** Only campaigns that end soon. */
	soon: boolean;
	sort: CampaignSort;
}

export const NO_FILTERS: CampaignFilters = {
	cls: "",
	group: "",
	map: "",
	mode: "",
	q: "",
	reward: "",
	show: "live",
	soon: false,
	sort: "board",
	status: "",
};

/** The params the page remembers, for `RememberedList`. */
export const REMEMBERED_PARAMS = `show sort soon ${CAMPAIGN_FACETS.join(" ")}`;

const MAX_VALUE = 64;

const oneOf = <T extends string>(
	allowed: readonly T[],
	value: string
): T | "" => allowed.find((known) => known === value) ?? "";

/** The filters of an address. A value the page does not know is no filter. */
export function readFilters(params: {
	get: (key: string) => string | null;
}): CampaignFilters {
	const text = (key: string) =>
		(params.get(key) ?? "").trim().slice(0, MAX_VALUE);
	return {
		cls: oneOf(HUB_CLASSES, text("cls").toLowerCase()),
		group: text("group"),
		map: text("map").toLowerCase(),
		mode: text("mode").toLowerCase(),
		q: text("q"),
		reward: text("reward"),
		show: showOf(params.get("show")),
		soon: params.get("soon") === "1",
		sort: oneOf(CAMPAIGN_SORTS, text("sort")) || NO_FILTERS.sort,
		status: oneOf(CAMPAIGN_STATUSES, text("status")),
	};
}

/** The address params of the filters: null for one that is not set. */
export function filterParams(
	filters: CampaignFilters
): Record<string, string | null> {
	const params: Record<string, string | null> = {
		q: filters.q || null,
		show: filters.show === NO_FILTERS.show ? null : filters.show,
		soon: filters.soon ? "1" : null,
		sort: filters.sort === NO_FILTERS.sort ? null : filters.sort,
	};
	for (const facet of CAMPAIGN_FACETS) {
		params[facet] = filters[facet] || null;
	}
	return params;
}

/** How many filters of the bar are on (not the search, quick filter or sort). */
export const activeFilterCount = (filters: CampaignFilters): number =>
	CAMPAIGN_FACETS.filter((facet) => filters[facet] !== "").length +
	Number(filters.soon);

/** Anything "Clear all" would change. */
export const isChanged = (filters: CampaignFilters): boolean =>
	Object.values(filterParams(filters)).some((value) => value !== null);

/** The filters of the bar off; the search, quick filter and sort stay. */
export const withoutFilters = (filters: CampaignFilters): CampaignFilters => ({
	...NO_FILTERS,
	q: filters.q,
	show: filters.show,
	sort: filters.sort,
});

/** "*Payload* " and "payload" are one mode. */
const modeKey = (mode: string): string =>
	mode.replaceAll("*", "").trim().toLowerCase();

const unique = (values: readonly string[]): string[] => [
	...new Set(values.filter(Boolean)),
];

const rewardTypes = (set: HubSet): string[] =>
	unique([
		...rewardsOf(set).map(rewardType),
		set.plusMonths > 0 ? PLUS_REWARD : "",
	]);

type StepValues = Record<StepFacet, string[]>;

interface Row {
	category: HubCategory;
	/** The search finds it. */
	found: boolean;
	set: HubSet;
	soon: boolean;
	steps: StepValues[];
	values: Record<Exclude<CampaignFacet, StepFacet>, string[]>;
}

const stepValues = ({ rules }: HubChallenge): StepValues => ({
	cls: rules?.classes ?? [],
	map: unique((rules?.maps ?? []).map((m) => m.pattern.trim().toLowerCase())),
	mode: unique((rules?.modes ?? []).map(modeKey)),
});

function rowsOf(hub: Hub, q: string, nowMs: number): Row[] {
	const found = new Set(
		searchHub(hub, q).categories.flatMap(({ sets }) => sets.map((s) => s.id))
	);
	return hub.categories.flatMap((category) =>
		category.sets.map((set) => ({
			category,
			found: found.has(set.id),
			set,
			soon: endsSoon(set.expiresAt, nowMs),
			steps: visibleSteps(set).map(stepValues),
			values: {
				group: [category.id],
				reward: rewardTypes(set),
				status: [statusOf(set)],
			},
		}))
	);
}

const isStepFacet = (facet: CampaignFacet): facet is StepFacet =>
	(STEP_FACETS as readonly string[]).includes(facet);

/** The steps that fit the mode, map and class filters, `skip` left out. */
const fittingSteps = (
	row: Row,
	filters: CampaignFilters,
	skip?: CampaignFacet
): StepValues[] =>
	row.steps.filter((step) =>
		STEP_FACETS.every(
			(facet) =>
				facet === skip ||
				filters[facet] === "" ||
				step[facet].includes(filters[facet])
		)
	);

/** A filter left out of the match, to count its own options. */
type Skip = CampaignFacet | "soon";

function fits(row: Row, filters: CampaignFilters, skip?: Skip): boolean {
	if (!row.found || (filters.soon && !row.soon && skip !== "soon")) {
		return false;
	}
	const wholeOk = CAMPAIGN_FACETS.every(
		(facet) =>
			isStepFacet(facet) ||
			facet === skip ||
			filters[facet] === "" ||
			row.values[facet].includes(filters[facet])
	);
	if (!wholeOk) {
		return false;
	}
	const step = skip === "soon" ? undefined : skip;
	const asked = STEP_FACETS.some((f) => f !== step && filters[f] !== "");
	return !asked || fittingSteps(row, filters, step).length > 0;
}

/** The values of one filter a campaign has, on the steps that still fit. */
const valuesOf = (
	row: Row,
	facet: CampaignFacet,
	filters: CampaignFilters
): string[] =>
	isStepFacet(facet)
		? unique(fittingSteps(row, filters, facet).flatMap((step) => step[facet]))
		: row.values[facet];

function countValues(
	rows: readonly Row[],
	facet: CampaignFacet,
	filters: CampaignFilters
): Map<string, number> {
	const counts = new Map<string, number>();
	for (const row of rows) {
		for (const value of valuesOf(row, facet, filters)) {
			counts.set(value, (counts.get(value) ?? 0) + 1);
		}
	}
	return counts;
}

/** Lists with an order of their own; the other filters read A to Z. */
const orderOf = (hub: Hub, facet: CampaignFacet): readonly string[] | null => {
	switch (facet) {
		case "cls":
			return HUB_CLASSES;
		case "group":
			return hub.categories.map((category) => category.id);
		case "status":
			return CAMPAIGN_STATUSES;
		default:
			return null;
	}
};

export const groupNames = (hub: Hub): Map<string, string> =>
	new Map(hub.categories.map((c) => [c.id, plainText(c.name)]));

/**
 * The options of one filter with how many campaigns each would show, every
 * other filter kept. Null when there is nothing to filter: no value leaves a
 * campaign of the quick filter out.
 */
function facetOf(
	hub: Hub,
	listed: readonly Row[],
	facet: CampaignFacet,
	filters: CampaignFilters
): FilterFacet[] | null {
	const chosen = filters[facet];
	const all = countValues(listed, facet, NO_FILTERS);
	if (chosen === "" && ![...all.values()].some((n) => n < listed.length)) {
		return null;
	}
	const counts = countValues(
		listed.filter((row) => fits(row, filters, facet)),
		facet,
		filters
	);
	if (chosen !== "" && !counts.has(chosen)) {
		counts.set(chosen, 0);
	}
	const order = orderOf(hub, facet);
	const names = groupNames(hub);
	const label = (value: string) => facetName(facet, value, names);
	return [...counts]
		.map(([value, count]) => ({ count, value }))
		.sort((a, b) =>
			order
				? order.indexOf(a.value) - order.indexOf(b.value)
				: label(a.value).localeCompare(label(b.value), "en")
		);
}

export interface CampaignResult {
	/** Only the filters that have something to filter. */
	facets: Partial<Record<CampaignFacet, FilterFacet[]>>;
	/** One group per category, or one per campaign when a sort is chosen. */
	groups: CampaignGroup[];
	/** What each quick filter would show, every other filter kept. */
	shows: Record<ShowChoice, number>;
	/** What "Ending soon" would show; null when it has nothing to filter. */
	soon: number | null;
	sorts: CampaignSort[];
	total: number;
}

/**
 * Filter, count and sort. The count beside an option is how many campaigns it
 * would show with every other filter kept, so picking it never surprises.
 */
export function applyFilters(
	hub: Hub,
	filters: CampaignFilters,
	nowMs: number
): CampaignResult {
	const rows = rowsOf(hub, filters.q, nowMs);
	const searched = filters.q !== "";
	const listed = rows.filter((row) => inShow(row.set, filters.show, searched));
	const facets: CampaignResult["facets"] = {};
	for (const facet of CAMPAIGN_FACETS) {
		const options = facetOf(hub, listed, facet, filters);
		if (options) {
			facets[facet] = options;
		}
	}
	const matching = rows.filter((row) => fits(row, filters));
	const countIn = (show: ShowChoice) =>
		matching.filter((row) => inShow(row.set, show, searched)).length;
	const ending = listed.filter((row) => row.soon).length;
	const ids = new Set(matching.map((row) => row.set.id));
	const groups = groupsOf(hub, filters.show, searched)
		.map((g) => ({ ...g, sets: g.sets.filter((set) => ids.has(set.id)) }))
		.filter((g) => g.sets.length > 0);
	return {
		facets,
		groups:
			filters.sort === "board"
				? groups
				: sortGroups(groups, filters.sort, nowMs),
		shows: Object.fromEntries(
			SHOW_CHOICES.map((show) => [show, countIn(show)])
		) as Record<ShowChoice, number>,
		soon:
			filters.soon || (ending > 0 && ending < listed.length)
				? listed.filter((row) => row.soon && fits(row, filters, "soon")).length
				: null,
		sorts: sortsFor(
			listed.map((row) => row.set),
			filters.sort
		),
		total: countIn(filters.show),
	};
}
