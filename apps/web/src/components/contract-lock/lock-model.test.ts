import { describe, expect, test } from "bun:test";

import { lockStepsOf, nextStep } from "./lock-model";

const contract = (over: Partial<Parameters<typeof lockStepsOf>[0]>) => ({
	id: "0123456789abcdef01234567",
	lockedReason: "Finish 1 Grand Contract first. You have 0.",
	...over,
});

const pack = {
	after: [],
	bonus: null,
	event: false,
	group: "Tours",
	image: null,
	ordered: true,
	steps: [],
};

describe("lockStepsOf", () => {
	test("each requirement has its words, its count and where to go", () => {
		const steps = lockStepsOf(
			contract({
				lockNeeds: [
					{ by: "level", have: 82, need: 80 },
					{ by: "grand", have: 0, need: 1 },
				],
			})
		);
		expect(steps).toEqual([
			{
				count: { have: 82, need: 80 },
				done: true,
				href: "/contracts/daily",
				key: "level",
				text: "Reach level 80",
			},
			{
				count: { have: 0, need: 1 },
				done: false,
				href: "/contracts/elite?tier=grand",
				key: "grand",
				text: "Finish 1 Grand Contract",
			},
		]);
		expect(nextStep(steps)).toEqual({ more: 0, step: steps[1] ?? null });
	});

	test("market contracts are on the Market tab", () => {
		const [step] = lockStepsOf(
			contract({ lockNeeds: [{ by: "job", have: 3, need: 10 }] })
		);
		expect(step?.href).toBe("/contracts/market");
		expect(step?.text).toBe("Finish 10 market contracts");
	});

	test("a campaign names the ones to finish first, done ones too", () => {
		const steps = lockStepsOf(
			contract({
				lockedReason: "Finish Act II first",
				pack: {
					...pack,
					after: [
						{ done: true, name: "Act I" },
						{ done: false, name: "Act II & III" },
						{ done: false, name: "Act IV" },
					],
				},
			})
		);
		expect(steps.map((s) => [s.text, s.done])).toEqual([
			["Finish Act I", true],
			["Finish Act II & III", false],
			["Finish Act IV", false],
		]);
		expect(steps[1]?.href).toBe(
			"/contracts/campaign?show=all&q=Act%20II%20%26%20III"
		);
		expect(nextStep(steps).more).toBe(1);
	});

	test("an event leads to its page, a price to the campaign", () => {
		const reason = "Join the event server to unlock";
		expect(
			lockStepsOf(
				contract({
					lockedReason: reason,
					pack: { ...pack, event: true, eventId: "e1" },
				})
			)
		).toEqual([
			{
				count: null,
				done: false,
				href: "/events/e1",
				key: "reason",
				text: reason,
			},
		]);
		expect(lockStepsOf(contract({ pack }))[0]?.href).toBe(
			"/contracts/campaign?set=0123456789abcdef01234567"
		);
	});

	test("a daily limit has only its reason", () => {
		const [step, ...rest] = lockStepsOf(
			contract({ lockedReason: "You have started 3 of 3 today." })
		);
		expect(rest).toEqual([]);
		expect(step).toMatchObject({ count: null, href: null });
	});
});
