// The `banlifts` server section (#5086): a ban lifted on the website is told to
// the game servers, so the ban that only one server has goes too.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BanModel } from "@hype/db";
import { BAN_LIFTS_SECTION_DAYS } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	MOD,
	OTHER,
	PLAYER,
	resetServerAdmin,
	setupServerAdmin,
} from "./testing";

const DAY_MS = 86_400_000;

let app: App;
beforeAll(async () => {
	app = await setupServerAdmin();
});
beforeEach(resetServerAdmin);

async function lifts(sim: SimServer): Promise<Record<string, number>> {
	const res = await sim.request("GET", "/bootstrap");
	const body = (await res.json()) as {
		sections: { banlifts: { accounts: Record<string, number> } };
	};
	return body.sections.banlifts.accounts;
}

const ban = (
	steamId: string,
	revokedAt: Date | undefined,
	extra: Record<string, unknown> = {}
) =>
	BanModel.create({
		createdAt: new Date(Date.now() - 20 * DAY_MS),
		permanent: true,
		reason: "Cheating",
		revokedAt,
		steamId,
		...extra,
	});

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const unix = (date: Date) => Math.floor(date.getTime() / 1000);

describe("banlifts section", () => {
	test("has the newest lift of an account, and no ban that still counts or was lifted long ago", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Upward" });
		const newest = daysAgo(1);
		await ban(PLAYER, daysAgo(3));
		await ban(PLAYER, newest);
		await ban(MOD, undefined);
		await ban(OTHER, daysAgo(BAN_LIFTS_SECTION_DAYS + 1));
		expect(await lifts(sim)).toEqual({ [PLAYER]: unix(newest) });
	});

	test("a ban limited to another server is not told to this one", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Upward" });
		await ban(PLAYER, daysAgo(1), { servers: ["a".repeat(24)] });
		await ban(OTHER, daysAgo(1), { servers: [String(sim.serverId)] });
		expect(Object.keys(await lifts(sim))).toEqual([OTHER]);
	});

	test("only official servers hear who was banned", async () => {
		const sim = await createSimServer(app, {
			name: "Community",
			trust: "community",
		});
		await ban(PLAYER, daysAgo(1));
		expect(await lifts(sim)).toEqual({});
	});
});
