// DB-backed tests (local replica set, throwaway database): how a whole-day
// event is written in the Discord posts (#5345).

import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { EventAnnouncementModel, EventModel, mongoose } from "@hype/db";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import type { postToFeed } from "../discord-feeds/post";
import { reportStartingSoon, reportToday } from "./reports";

const DB_URL = process.env.EVENTS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
const MINUTE = 60_000;

const SHORT_DAY = /\) Sat,? 2 May, all day$/;
const FULL_DAY = /^Tuesday,? 5 January 2027, all day$/;

/** Keeps the text of every card instead of sending it. */
const recorder = () => {
	const texts: string[] = [];
	const post: typeof postToFeed = (_feed, _key, body) => {
		const [card] = body.embeds as { description?: string }[];
		texts.push(card?.description ?? "");
		return Promise.resolve("sent");
	};
	return { post, texts };
};

/** A whole day starts and ends at the same midnight, in the zone of its host. */
const wholeDayAt = (iso: string, title: string) =>
	EventModel.create({
		endAt: new Date(iso),
		rsvpCounts: {},
		startAt: new Date(iso),
		title,
	});

beforeAll(async () => {
	await mongoose.connect(DB_URL);
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		EventModel.deleteMany({}),
		EventAnnouncementModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("a whole day has one date for every reader", () => {
	test("in the post of the day, whatever the host's time zone", async () => {
		await wholeDayAt("2026-05-01T16:00:00Z", "Singapore day");
		await wholeDayAt("2026-05-01T15:00:00Z", "Japan day");
		await wholeDayAt("2026-05-02T04:00:00Z", "New York day");
		const { post, texts } = recorder();
		// 2 May, 07:00 in Singapore.
		await reportToday(new Date("2026-05-01T23:00:00Z"), post);
		const days = (texts[0] ?? "")
			.split("\n")
			.filter((line) => line.endsWith(", all day"));
		expect(days).toHaveLength(3);
		for (const line of days) {
			expect(line).toMatch(SHORT_DAY);
		}
	});

	test("on its own card, with no time that Discord moves", async () => {
		// 5 January at midnight in Singapore.
		const at = "2027-01-04T16:00:00Z";
		await wholeDayAt(at, "Whole day");
		const { post, texts } = recorder();
		await reportStartingSoon(
			"hourly",
			new Date(new Date(at).getTime() - 45 * MINUTE),
			post
		);
		expect(texts).toHaveLength(1);
		expect(texts[0]?.split("\n")[0]).toMatch(FULL_DAY);
	});
});
