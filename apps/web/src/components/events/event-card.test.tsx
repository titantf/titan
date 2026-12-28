/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { EventActions } from "./event-card";
import type { EventItem } from "./types";

const HOUR = 3_600_000;
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

const event = (patch: Partial<EventItem>): EventItem => ({
	allDay: false,
	banner: "",
	canRegister: false,
	counts: { maybe: 0, no: 0, yes: 0 },
	createdAt: at(-48),
	deleted: false,
	endAt: at(1),
	excerpt: "",
	host: null,
	id: "a".repeat(24),
	legacyId: null,
	link: "",
	live: true,
	myRsvp: null,
	parentId: null,
	pending: false,
	recurring: false,
	repeatInterval: "none",
	serverIp: "10.0.0.1:27015",
	startAt: at(-1),
	tags: [],
	title: "Payload night",
	views: 0,
	...patch,
});

const render = (patch: Partial<EventItem>) =>
	renderToStaticMarkup(<EventActions event={event(patch)} />);

describe("EventActions", () => {
	test("a live or coming event on a server can be joined", () => {
		expect(render({})).toContain("Connect");
		expect(render({ endAt: at(3), live: false, startAt: at(2) })).toContain(
			"Connect"
		);
	});

	test("an event that is over cannot", () => {
		expect(render({ endAt: at(-1), live: false, startAt: at(-3) })).toBe("");
	});

	test("the link of an event stays after it, for what it left behind", () => {
		expect(
			render({
				endAt: at(-1),
				link: "https://example.com/recap",
				live: false,
				serverIp: "",
				startAt: at(-3),
			})
		).toContain("Open link");
	});
});
