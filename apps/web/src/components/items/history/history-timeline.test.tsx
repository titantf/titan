/// <reference types="bun" />
// The rail of a copy's history joins the markers: it ends at the last one.
import { expect, test } from "bun:test";
import type { HistoryEvent } from "@hype/contracts/item-history";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { HistoryTimeline } from "./history-timeline";

const event = (seq: number): HistoryEvent => ({
	actor: null,
	at: "2026-12-01T00:00:00.000Z",
	event: "created",
	from: null,
	id: `e${seq}`,
	origin: "drop",
	price: null,
	quantity: 1,
	recorded: true,
	seq,
	source: null,
	staff: null,
	to: null,
	via: null,
});

const MORE = {
	error: null,
	fetchNextPage: () => undefined,
	hasNextPage: false,
	isFetchingNextPage: false,
};

/** How many pieces of rail a history with this many events draws. */
const rails = (count: number): number => {
	const events = Array.from({ length: count }, (_, seq) => event(seq));
	const html = renderWithSwitches(
		<HistoryTimeline
			events={events}
			more={MORE}
			quality="Rare"
			total={count}
		/>,
		null
	);
	return html.split("-bottom-6").length - 1;
};

test("one event has no rail", () => {
	expect(rails(1)).toBe(0);
});

test("the rail runs between the events and stops at the last", () => {
	expect(rails(3)).toBe(2);
});
