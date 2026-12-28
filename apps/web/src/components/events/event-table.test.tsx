/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { EventRows, EventTable } from "./event-table";
import type { EventItem, EventPage } from "./types";
import { formatEventRange } from "./utils";

const TITLE = "Freak Fortress: World Domination on every map we have";

const event: EventItem = {
	allDay: false,
	banner: "",
	canRegister: true,
	counts: { maybe: 0, no: 0, yes: 1 },
	createdAt: "2026-12-01T00:00:00.000Z",
	deleted: false,
	endAt: "2026-12-20T13:00:00.000Z",
	excerpt: "",
	host: null,
	id: "e1",
	legacyId: null,
	link: "",
	live: false,
	myRsvp: "yes",
	parentId: null,
	pending: true,
	recurring: true,
	repeatInterval: "week",
	serverIp: "",
	startAt: "2026-12-20T11:45:00.000Z",
	tags: ["Community"],
	title: TITLE,
	views: 3,
};

const render = (props: Omit<Parameters<typeof EventRows>[0], "events">) =>
	renderWithSwitches(
		<EventRows events={[event]} {...props} />,
		allSwitches(true)
	);

describe("EventRows", () => {
	test("the whole title, the year, the state and the tags of an event", () => {
		const html = render({});
		expect(html).toContain(TITLE);
		expect(html).not.toContain("truncate");
		expect(html).toContain('href="/events/e1"');
		expect(html).toContain("2026");
		expect(html).toContain("Pending");
		expect(html).toContain("Community");
		expect(html).toContain('aria-label="Recurring"');
	});

	test("the host, the answer and Edit only where the page asks for them", () => {
		const bare = render({});
		expect(bare).not.toContain("titan.tf");
		expect(bare).not.toContain('aria-label="Going"');
		expect(bare).not.toContain('href="/events/e1/edit"');
		const full = render({ editable: true, showHost: true, showRsvp: true });
		expect(full).toContain("titan.tf");
		expect(full).toContain('aria-label="Going"');
		expect(full).toContain('href="/events/e1/edit"');
	});
});

describe("EventTable", () => {
	const endpoint = "/api/events/mine";
	const table = (item: EventItem) => {
		const page: EventPage = {
			items: [item],
			limit: 20,
			page: 1,
			pages: 1,
			total: 1,
		};
		const client = new QueryClient();
		client.setQueryData(["events", "table", endpoint, undefined, "list"], {
			pageParams: [1],
			pages: [page],
		});
		return renderWithSwitches(
			<QueryClientProvider client={client}>
				<EventTable
					empty={{ description: "", title: "No events" }}
					endpoint={endpoint}
				/>
			</QueryClientProvider>,
			allSwitches(true)
		);
	};

	test("the table shows the same dates as the rows on a phone", () => {
		for (const item of [
			event,
			{ ...event, allDay: true, endAt: null },
			{ ...event, endAt: null },
		]) {
			// Once in the rows, once in the table.
			expect(table(item).split(formatEventRange(item))).toHaveLength(3);
		}
	});
});
