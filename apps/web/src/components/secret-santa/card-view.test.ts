import { describe, expect, test } from "bun:test";
import {
	defaultSantaSchedule,
	type SantaOutgoingView,
	type SantaStage,
	type SantaState,
	type SantaViewer,
} from "@hype/contracts/secret-santa";

import { givenText, santaCardView, santaCardWhen } from "./card-view";

const schedule = defaultSantaSchedule(2026);

function stateAt(
	stage: SantaStage | null,
	viewer: Partial<SantaViewer> | null
): SantaState {
	return {
		event: stage
			? {
					cancelReason: null,
					id: "e",
					joinedCount: 12,
					minItemValueCents: 500,
					schedule,
					stage,
					year: 2026,
				}
			: null,
		now: "2026-12-18T12:00:00.000Z",
		viewer: viewer
			? {
					entry: null,
					incoming: null,
					outgoing: null,
					recipient: null,
					staff: false,
					...viewer,
				}
			: null,
	};
}

const outgoing = (
	over: Partial<SantaOutgoingView> = {}
): SantaOutgoingView => ({
	canChange: true,
	canUnwrap: true,
	card: "",
	id: "p",
	items: [],
	openedAt: null,
	paper: "pine",
	returnedReason: null,
	state: "wrapped",
	wrappedAt: "2026-12-10T00:00:00.000Z",
	...over,
});

const label = (state: SantaState) => {
	const view = santaCardView(state);
	if (!view) {
		return null;
	}
	return view.action === "signin" ? "signin" : view.action.label;
};

describe("santaCardView", () => {
	test("no card without a running event", () => {
		expect(santaCardView(stateAt(null, null))).toBeNull();
		for (const stage of ["upcoming", "done", "cancelled"] as const) {
			expect(santaCardView(stateAt(stage, {}))).toBeNull();
		}
	});

	test("signed out while joining is open: sign in to join", () => {
		const view = santaCardView(stateAt("join", null));
		expect(view?.action).toBe("signin");
		expect(view?.line).toContain("12 players have joined");
	});

	test("one clear action for each state of a signed-in player", () => {
		expect(label(stateAt("join", {}))).toBe("Join and put in a gift");
		const waiting = stateAt("join", {
			entry: { matchedAt: null, state: "waiting" },
			outgoing: outgoing(),
		});
		expect(label(waiting)).toBe("See your gift");
		expect(santaCardView(waiting)?.line).toBe(
			"Your gift is in. Waiting for a match."
		);
		const matched = stateAt("waiting", {
			entry: { matchedAt: "2026-12-11T00:00:00.000Z", state: "matched" },
			outgoing: outgoing({ canChange: false, canUnwrap: false }),
		});
		expect(santaCardView(matched)?.line).toBe(
			"You are matched. Gifts open on 25 Dec, 00:00 UTC."
		);
		expect(santaCardView(matched, "America/New_York")?.line).toBe(
			"You are matched. Gifts open on 24 Dec, 19:00 EST."
		);
		const ready = stateAt("open", {
			entry: { matchedAt: "2026-12-11T00:00:00.000Z", state: "matched" },
			incoming: {
				autoDelivered: false,
				canOpen: true,
				card: null,
				id: "i",
				items: null,
				openedAt: null,
				paper: "kraft",
				santa: null,
				state: "wrapped",
			},
			outgoing: outgoing({ canChange: false, canUnwrap: false }),
		});
		expect(label(ready)).toBe("Go to your gift");
	});

	test("the track and the shake follow the viewer's gift", () => {
		expect(santaCardView(stateAt("join", {}))?.steps).toEqual([]);
		const waiting = santaCardView(
			stateAt("join", {
				entry: { matchedAt: null, state: "waiting" },
				outgoing: outgoing(),
			})
		);
		expect(waiting?.steps.map((step) => step.state)).toEqual([
			"done",
			"now",
			"next",
		]);
		expect(waiting?.steps[2]?.label).toBe("Opens 25 Dec");
		expect(waiting?.shake).toBe(false);
		const ready = santaCardView(
			stateAt("open", {
				entry: { matchedAt: "2026-12-11T00:00:00.000Z", state: "matched" },
				incoming: {
					autoDelivered: false,
					canOpen: true,
					card: null,
					id: "i",
					items: null,
					openedAt: null,
					paper: "candy",
					santa: null,
					state: "wrapped",
				},
				outgoing: outgoing({ canChange: false, canUnwrap: false }),
			})
		);
		expect(ready?.shake).toBe(true);
		expect(ready?.steps[2]).toEqual({ label: "Open now", state: "now" });
	});

	test("both gifts opened: the card says so", () => {
		const view = santaCardView(
			stateAt("open", {
				entry: { matchedAt: "2026-12-11T00:00:00.000Z", state: "matched" },
				incoming: {
					autoDelivered: false,
					canOpen: false,
					card: "",
					id: "i",
					items: [],
					openedAt: "2026-12-25T01:00:00.000Z",
					paper: "candy",
					santa: { avatar: "", name: "Medic", profileHref: null },
					state: "opened",
				},
				outgoing: outgoing({
					canChange: false,
					canUnwrap: false,
					openedAt: "2026-12-25T02:00:00.000Z",
					state: "opened",
				}),
				recipient: { avatar: "", name: "Scout", profileHref: null },
			})
		);
		expect(view?.line).toBe("You opened your gift, and Scout opened yours.");
		expect(view?.steps[2]).toEqual({ label: "Opened", state: "done" });
	});

	test("a gift that came back, and joining closed without a gift", () => {
		const back = stateAt("waiting", {
			entry: { matchedAt: null, state: "returned" },
			outgoing: outgoing({ returnedReason: "solo", state: "returned" }),
		});
		expect(santaCardView(back)?.line).toContain("came back");
		expect(santaCardView(stateAt("waiting", {}))?.line).toBe(
			"Joining is closed. 12 players have joined this year."
		);
	});
});

describe("givenText", () => {
	const recipient = { avatar: "", name: "Scout", profileHref: null };
	const given = (
		over: Partial<SantaOutgoingView>,
		to: SantaViewer["recipient"] = recipient
	) =>
		givenText({
			entry: null,
			incoming: null,
			outgoing: outgoing({ state: "opened", ...over }),
			recipient: to,
			staff: false,
		});

	test("opened by the recipient, or delivered without being opened", () => {
		expect(given({})).toBe("Scout opened your gift.");
		expect(given({}, null)).toBe("Your gift was opened.");
		expect(given({ autoDelivered: true })).toBe(
			"Your gift was delivered to Scout."
		);
		expect(given({ autoDelivered: true }, null)).toBe(
			"Your gift was delivered."
		);
	});
});

describe("santaCardWhen", () => {
	test("counts down to the next moment", () => {
		const now = Date.parse("2026-12-24T20:30:00.000Z");
		expect(santaCardWhen(stateAt("join", null), now)).toBe(
			"Joining closes in 2 h 30 min"
		);
		expect(santaCardWhen(stateAt("waiting", null), now)).toBe(
			"Gifts open in 3 h 30 min"
		);
		expect(santaCardWhen(stateAt("open", null), now)).toBe("Gifts are open");
	});
});
