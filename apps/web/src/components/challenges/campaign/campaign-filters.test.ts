/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	activeFilterCount,
	applyFilters,
	type CampaignFilters,
	filterParams,
	isChanged,
	NO_FILTERS,
	readFilters,
	withoutFilters,
} from "./campaign-filters";
import {
	NOW_MS,
	sampleAmount,
	sampleCategory,
	sampleHub,
	sampleReward,
	sampleSet,
	sampleStep,
} from "./campaign-test-data";

/** payload and heist run now, quiet has no rules, over is done, gone ended. */
const hub = () =>
	sampleHub([
		sampleCategory("Summer", [
			sampleSet("payload", {
				challenges: [
					sampleStep("Push", {
						classes: ["heavy"],
						maps: ["pl_upward"],
						modes: ["payload"],
						progress: 5,
					}),
					sampleStep("Hold", { classes: ["medic"], maps: ["cp_dustbowl"] }),
				],
				// Ends today, six hours from now.
				expiresAt: "2026-06-10T18:00:00.000Z",
				rewards: [sampleAmount("Credits", 500)],
			}),
			sampleSet("quiet", { challenges: [sampleStep("Anything")] }),
		]),
		sampleCategory("Classics", [
			sampleSet("heist", {
				challenges: [
					sampleStep("Steal", {
						classes: ["medic"],
						maps: ["pl_upward"],
						modes: ["*Payload* "],
					}),
				],
				expiresAt: "2026-07-20T00:00:00.000Z",
				rewards: [sampleReward("Summer Crate")],
			}),
			sampleSet("over", {
				buckets: ["completed"],
				challenges: [sampleStep("Win", { progress: 10 })],
			}),
			sampleSet("gone", {
				buckets: ["expired"],
				challenges: [sampleStep("Late")],
				expired: true,
				expiresAt: "2026-06-10T11:00:00.000Z",
			}),
		]),
	]);

const run = (patch: Partial<CampaignFilters> = {}, data = hub()) =>
	applyFilters(data, { ...NO_FILTERS, ...patch }, NOW_MS);

const idsOf = (patch: Partial<CampaignFilters> = {}) =>
	run(patch).groups.flatMap(({ sets }) => sets.map((set) => set.id));

const countsOf = (
	facet: keyof ReturnType<typeof run>["facets"],
	patch: Partial<CampaignFilters> = {}
) =>
	Object.fromEntries(
		(run(patch).facets[facet] ?? []).map(({ count, value }) => [value, count])
	);

const read = (query: string) => readFilters(new URLSearchParams(query));

describe("the address", () => {
	test("is empty for the page as it opens", () => {
		expect(read("")).toEqual(NO_FILTERS);
		const values = Object.values(filterParams(NO_FILTERS));
		expect(values.every((value) => value === null)).toBe(true);
	});

	test("keeps every filter there and back", () => {
		const filters: CampaignFilters = {
			cls: "medic",
			group: "Summer",
			map: "pl_upward",
			mode: "payload",
			q: "push",
			reward: "Credits",
			show: "completed",
			soon: true,
			sort: "az",
			status: "active",
		};
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(filterParams(filters))) {
			params.set(key, value ?? "");
		}
		expect(readFilters(params)).toEqual(filters);
	});

	test("opens the old links", () => {
		expect(read("show=completed").show).toBe("completed");
		expect(read("show=expired").show).toBe("expired");
		expect(read("show=live").show).toBe("live");
		expect(read("show=all").show).toBe("all");
		expect(read("sort=ending").sort).toBe("ending");
	});

	test("reads a value the page does not know as no filter", () => {
		expect(read("show=x&sort=x&cls=x&status=x&soon=x")).toEqual(NO_FILTERS);
	});
});

describe("clearing", () => {
	const filters = {
		...NO_FILTERS,
		map: "pl_upward",
		q: "push",
		show: "expired" as const,
		soon: true,
		sort: "az" as const,
	};

	test("counts only the filters of the bar", () => {
		expect(activeFilterCount(filters)).toBe(2);
		expect(activeFilterCount(withoutFilters(filters))).toBe(0);
	});

	test("the sheet keeps the search, the quick filter and the sort", () => {
		expect(withoutFilters(filters)).toEqual({
			...NO_FILTERS,
			q: "push",
			show: "expired",
			sort: "az",
		});
	});

	test("Clear all shows while anything differs", () => {
		expect(isChanged(NO_FILTERS)).toBe(false);
		expect(isChanged({ ...NO_FILTERS, show: "all" })).toBe(true);
		expect(isChanged({ ...NO_FILTERS, sort: "az" })).toBe(true);
	});
});

describe("quick filters", () => {
	test("show the campaigns of the old tabs, or all of them", () => {
		expect(idsOf()).toEqual(["payload", "quiet", "heist"]);
		expect(idsOf({ show: "completed" })).toEqual(["over"]);
		expect(idsOf({ show: "expired" })).toEqual(["gone"]);
		expect(idsOf({ show: "all" })).toHaveLength(5);
	});

	test("count what each would show with the other filters kept", () => {
		expect(run().shows).toEqual({
			all: 5,
			completed: 1,
			expired: 1,
			live: 3,
		});
		expect(run({ map: "pl_upward" }).shows).toEqual({
			all: 2,
			completed: 0,
			expired: 0,
			live: 2,
		});
	});
});

describe("filters", () => {
	test("each keeps the campaigns that have the value", () => {
		expect(idsOf({ group: "Classics" })).toEqual(["heist"]);
		expect(idsOf({ mode: "payload" })).toEqual(["payload", "heist"]);
		expect(idsOf({ map: "cp_dustbowl" })).toEqual(["payload"]);
		expect(idsOf({ reward: "Credits" })).toEqual(["payload"]);
		expect(idsOf({ status: "new" })).toEqual(["quiet", "heist"]);
		expect(idsOf({ q: "crate" })).toEqual(["heist"]);
	});

	test("map and class have to fit one and the same step", () => {
		// payload has both, but on two different steps.
		expect(idsOf({ cls: "medic", map: "pl_upward" })).toEqual(["heist"]);
	});

	test("an option counts what picking it shows", () => {
		expect(countsOf("cls")).toEqual({ heavy: 1, medic: 2 });
		expect(countsOf("cls", { map: "pl_upward" })).toEqual({
			heavy: 1,
			medic: 1,
		});
		// Its own choice does not empty the other options.
		expect(countsOf("cls", { cls: "heavy" })).toEqual({ heavy: 1, medic: 2 });
	});

	test("every count is the length of the list it opens", () => {
		const { facets } = run({ cls: "medic" });
		for (const [facet, options] of Object.entries(facets)) {
			for (const { count, value } of options) {
				expect(idsOf({ cls: "medic", [facet]: value })).toHaveLength(count);
			}
		}
	});

	test("one with nothing to filter is left out", () => {
		const plain = sampleHub([
			sampleCategory("Summer", [
				sampleSet("a", { challenges: [sampleStep("One")] }),
				sampleSet("b", { challenges: [sampleStep("Two")] }),
			]),
		]);
		const result = run({}, plain);
		expect(result.facets).toEqual({});
		expect(result.soon).toBeNull();
		// A link may still ask for it: then it shows, to be taken off again.
		expect(run({ map: "pl_upward" }, plain).facets.map).toEqual([
			{ count: 0, value: "pl_upward" },
		]);
	});
});

test("the link of a past event finds a campaign the player missed", () => {
	const data = sampleHub([
		sampleCategory("Winter", [
			sampleSet("New Year 2027", { buckets: [], expired: true }),
			sampleSet("Smissmas"),
		]),
	]);
	const link = read("show=all&q=New Year 2027");
	const found = applyFilters(data, link, NOW_MS);
	expect(found.groups.flatMap(({ sets }) => sets.map((s) => s.id))).toEqual([
		"New Year 2027",
	]);
	expect(found.total).toBe(1);
	expect(found.shows).toEqual({ all: 1, completed: 0, expired: 0, live: 0 });
	// Without the search the page lists what it always did.
	expect(run({ show: "all" }, data).total).toBe(1);
});

describe("ending soon", () => {
	test("has the campaign that ends today, not the one that just ended", () => {
		expect(idsOf({ soon: true })).toEqual(["payload"]);
		expect(idsOf({ show: "all", soon: true })).toEqual(["payload"]);
		expect(run().soon).toBe(1);
	});

	test("a campaign that ends this very moment is over", () => {
		const data = sampleHub([
			sampleCategory("Summer", [
				sampleSet("edge", { expiresAt: new Date(NOW_MS).toISOString() }),
			]),
		]);
		expect(run({ soon: true }, data).total).toBe(0);
	});
});

describe("an empty result", () => {
	test("has no groups and no campaigns", () => {
		const result = run({ q: "nothing has this" });
		expect(result.groups).toEqual([]);
		expect(result.total).toBe(0);
		expect(result.shows).toEqual({
			all: 0,
			completed: 0,
			expired: 0,
			live: 0,
		});
	});

	test("keeps the filters, so they can be taken off", () => {
		const result = run({ cls: "heavy", map: "cp_dustbowl" });
		expect(result.total).toBe(0);
		expect(result.facets.cls).toContainEqual({ count: 0, value: "heavy" });
		expect(result.facets.map).toContainEqual({
			count: 0,
			value: "cp_dustbowl",
		});
	});

	test("a hub without campaigns", () => {
		expect(run({}, sampleHub([]))).toMatchObject({
			facets: {},
			groups: [],
			soon: null,
			total: 0,
		});
	});
});
