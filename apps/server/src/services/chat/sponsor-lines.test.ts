// Sponsor lines (#99): nothing shows before an admin approved exactly this
// text, a removed line is gone at once, and Titan+ members and players under
// 18 never get one.
//
// Run: bun test src/services/chat/sponsor-lines.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	setSystemTime,
	test,
} from "bun:test";
import {
	type SponsorLineValues,
	sponsorLineInputSchema,
} from "@hype/contracts/sponsor-lines";
import { mongoose, ServerLogModel, SponsorLineModel } from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import {
	approveSponsorLine,
	createSponsorLine,
	listSponsorLines,
	removeSponsorLine,
	sponsorLineFor,
	updateSponsorLine,
} from "./sponsor-lines";

setDefaultTimeout(30_000);

const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
const NOW = new Date("2026-12-23T08:00:00Z");
const DAY_MS = 86_400_000;
const daysOn = (days: number) => new Date(NOW.getTime() + days * DAY_MS);
const adult = { ageBracket: "18plus", plusUntil: null };

const booking: SponsorLineValues = {
	endsAt: daysOn(7),
	href: "https://example.com/titan",
	note: "",
	price: "Example price",
	sponsor: "Example",
	startsAt: daysOn(-1),
	surfaces: ["game", "site"],
	text: "Example text.",
};

const bookLive = async (patch: Partial<SponsorLineValues> = {}) => {
	const line = await createSponsorLine(actor, { ...booking, ...patch });
	return await approveSponsorLine(actor, line.id, line.revision, NOW);
};

beforeAll(async () => {
	await setupGameTests(["SponsorLine", "ServerLog"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	// The save itself reads the clock, so it must be the day of the booking.
	setSystemTime(NOW);
});

afterAll(() => {
	setSystemTime();
});

describe("sponsor lines", () => {
	test("shows nothing before a booking and before its approval", async () => {
		expect(await sponsorLineFor("site", adult, NOW)).toBeNull();
		const line = await createSponsorLine(actor, booking);
		expect(await sponsorLineFor("site", adult, NOW)).toBeNull();
		const approved = await approveSponsorLine(actor, line.id, 1, NOW);
		expect(approved.state).toBe("live");
		expect(await sponsorLineFor("site", adult, NOW)).toEqual({
			href: booking.href,
			id: line.id,
			sponsor: booking.sponsor,
			text: booking.text,
		});
		expect(await ServerLogModel.countDocuments()).toBe(2);
	});

	test("shows only between its dates and in its places", async () => {
		await bookLive({ surfaces: ["game"] });
		expect(await sponsorLineFor("site", adult, NOW)).toBeNull();
		expect(await sponsorLineFor("game", adult, NOW)).not.toBeNull();
		expect(await sponsorLineFor("game", adult, daysOn(-2))).toBeNull();
		expect(await sponsorLineFor("game", adult, booking.endsAt)).toBeNull();
	});

	test("Titan+ members and players under 18 get none", async () => {
		await bookLive();
		const plus = { ...adult, plusUntil: daysOn(1) };
		const past = { ...adult, plusUntil: daysOn(-1) };
		const minor = { ...adult, ageBracket: "under18" };
		expect(await sponsorLineFor("site", plus, NOW)).toBeNull();
		expect(await sponsorLineFor("site", minor, NOW)).toBeNull();
		expect(await sponsorLineFor("site", past, NOW)).not.toBeNull();
	});

	test("a change needs approval again, for the text the admin read", async () => {
		const line = await bookLive();
		const changed = await updateSponsorLine(actor, line.id, {
			...booking,
			text: "Another text.",
		});
		expect(changed).toMatchObject({ revision: 2, state: "pending" });
		expect(await sponsorLineFor("site", adult, NOW)).toBeNull();
		await expect(
			approveSponsorLine(actor, line.id, 1, NOW)
		).rejects.toMatchObject({ status: 409 });
		await approveSponsorLine(actor, line.id, 2, NOW);
		expect((await sponsorLineFor("site", adult, NOW))?.text).toBe(
			"Another text."
		);
	});

	test("a form opened before someone else's change does not undo it", async () => {
		const line = await createSponsorLine(actor, { ...booking, revision: 9 });
		expect(line.revision).toBe(1);
		const edit = (text: string) =>
			updateSponsorLine(actor, line.id, { ...booking, revision: 1, text });
		await edit("First change.");
		await expect(edit("Second change.")).rejects.toMatchObject({ status: 409 });
		expect(await listSponsorLines(NOW)).toMatchObject([
			{ revision: 2, text: "First change." },
		]);
	});

	test("a removed line is gone for good and keeps its record", async () => {
		const line = await bookLive();
		await removeSponsorLine(actor, line.id, "Breaks the rules", NOW);
		expect(await sponsorLineFor("site", adult, NOW)).toBeNull();
		await expect(
			updateSponsorLine(actor, line.id, booking)
		).rejects.toMatchObject({ status: 409 });
		await expect(
			approveSponsorLine(actor, line.id, 1, NOW)
		).rejects.toMatchObject({ status: 409 });
		expect(await listSponsorLines(NOW)).toMatchObject([
			{ removedReason: "Breaks the rules", state: "removed" },
		]);
		expect(await SponsorLineModel.countDocuments()).toBe(1);
	});

	test("lines that run at once take turns", async () => {
		const first = await bookLive();
		const second = await bookLive({ sponsor: "Second" });
		const shown = await Promise.all(
			[0, 1].map((quarter) =>
				sponsorLineFor(
					"site",
					adult,
					new Date(NOW.getTime() + quarter * 15 * 60_000)
				)
			)
		);
		expect(new Set(shown.map((line) => line?.id))).toEqual(
			new Set([first.id, second.id])
		);
	});
});

describe("what a booking may hold", () => {
	const body = {
		...booking,
		endsAt: booking.endsAt.toISOString(),
		startsAt: booking.startsAt.toISOString(),
	};
	const accepts = (patch: Record<string, unknown>) =>
		sponsorLineInputSchema.safeParse({ ...body, ...patch }).success;

	test("a real https address and one line of text that fits the game", () => {
		expect(accepts({})).toBe(true);
		expect(accepts({ href: "http://example.com" })).toBe(false);
		expect(accepts({ href: "https://user@example.com" })).toBe(false);
		expect(accepts({ href: "https://example.com:8080/" })).toBe(false);
		expect(accepts({ href: "javascript:alert(1)" })).toBe(false);
		expect(accepts({ text: "two\nlines" })).toBe(false);
		expect(accepts({ text: "\u0007FF0000red" })).toBe(false);
		expect(accepts({ sponsor: "é".repeat(17) })).toBe(false);
		expect(accepts({ price: " " })).toBe(false);
		expect(accepts({ surfaces: [] })).toBe(false);
		expect(accepts({ surfaces: ["site", "site"] })).toBe(false);
		expect(accepts({ endsAt: body.startsAt })).toBe(false);
	});
});
