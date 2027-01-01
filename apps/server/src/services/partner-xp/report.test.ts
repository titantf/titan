// Partner XP reports against the server's hourly cap (#4090): a report counts
// in its own hour, so a backlog sent after an outage is paid in full, and an
// hour that is over the cap still pauses the server.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { PARTNER_SERVER_HOURLY_CAP } from "@hype/contracts/partner-xp";
import { mongoose, PartnerServerModel, PartnerXpHourModel } from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { partnerSignature } from "./keys";
import { acceptPartnerReport } from "./report";
import { revokePartnerServer, updatePartnerServer } from "./staff";

setDefaultTimeout(60_000);

const HOUR_MS = 3_600_000;
const KEY_HASH = "a".repeat(64);
const PLAYER = "76561198000000111";
const STAFF = { id: new mongoose.Types.ObjectId(), name: "Staff" };
/** 300 s (85 XP) and 2 kills (60 XP), at the trial tier's 25 %. */
const LINE_XP = 36;
/** The middle of an hour: the report's five minutes stay inside it. */
const NOW = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS + HOUR_MS / 2);

beforeAll(async () => {
	await setupGameTests(["PartnerServer", "PartnerXpHour", "PartnerXpReport"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const partner = () =>
	PartnerServerModel.create({ keyHash: KEY_HASH, name: "Partner" });

/** A signed report about `hoursAgo`, sent now. */
async function send(
	id: mongoose.Types.ObjectId,
	hoursAgo: number,
	reportId = `report-${hoursAgo}`
) {
	const partnerId = String(id);
	const at = NOW.getTime() / 1000 - hoursAgo * 3600;
	const payload = JSON.stringify({
		at,
		from: at - 300,
		id: reportId,
		players: [{ kill: 2, seconds: 300, steamId: PLAYER }],
		v: 1,
	});
	const timestamp = String(NOW.getTime() / 1000);
	const input = { keyHash: KEY_HASH, partnerId, payload, timestamp };
	const result = await acceptPartnerReport(
		{
			authorization: `Bearer tpk_${partnerId}`,
			payload,
			signature: partnerSignature(input),
			timestamp,
		},
		NOW
	);
	return result.players[0]?.xp;
}

/** The server already paid its whole cap in the hour of `NOW`. */
const fillThisHour = (id: mongoose.Types.ObjectId) =>
	PartnerXpHourModel.create({
		hour: new Date(Math.floor(NOW.getTime() / HOUR_MS) * HOUR_MS),
		key: `p:${String(id)}`,
		xp: PARTNER_SERVER_HOURLY_CAP.trial,
	});

const statusOf = async (id: mongoose.Types.ObjectId) =>
	(await PartnerServerModel.findById(id).lean())?.status;

describe("the server's hourly cap", () => {
	test("a late report counts in its own hour", async () => {
		const { _id } = await partner();
		await fillThisHour(_id);
		expect(await send(_id, 3)).toBe(LINE_XP);
		expect(await send(_id, 2)).toBe(LINE_XP);
		expect(await statusOf(_id)).toBe("active");
	});

	test("a report of a full hour pays nothing and pauses the server", async () => {
		const { _id } = await partner();
		await fillThisHour(_id);
		expect(await send(_id, 0)).toBe(0);
		expect(await statusOf(_id)).toBe("paused");
	});

	test("a resumed server is not paused again for the same hour (#6434)", async () => {
		const { _id } = await partner();
		await fillThisHour(_id);
		await send(_id, 0);
		await updatePartnerServer(STAFF, String(_id), { status: "active" });
		expect(await send(_id, 0, "report-second")).toBe(0);
		expect(await send(_id, 0, "report-third")).toBe(0);
		expect(await send(_id, 2)).toBe(LINE_XP);
		expect(await statusOf(_id)).toBe("active");
	});

	test("a report never brings a revoked server back (#6435)", async () => {
		const { _id } = await partner();
		await fillThisHour(_id);
		await Promise.allSettled([
			...["a", "b", "c", "d"].map((n) => send(_id, 0, `report-race-${n}`)),
			revokePartnerServer(STAFF, String(_id)),
		]);
		expect(await statusOf(_id)).toBe("revoked");
	});
});
