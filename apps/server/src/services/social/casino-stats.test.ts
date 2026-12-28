// The casino numbers of a profile (profile-extras.ts, `casinoStats`).
import { beforeEach, expect, test } from "bun:test";
import { CoinflipModel, type mongoose } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { casinoStats } from "./profile-extras";

setupTestDb("casino-stats");
beforeEach(clearTestDatabase);

type Id = mongoose.Types.ObjectId;

let number = 0;
const flip = (hostId: Id, over?: { participantId: Id; winnerId: Id }) => {
	number += 1;
	return CoinflipModel.create({
		ended: Boolean(over),
		hash: "h",
		hostId,
		hostSide: 1,
		number,
		participantSide: 2,
		publicSeed: "p",
		serverSeed: "s",
		win: 1,
		...over,
	});
};

test("an open coinflip is neither played nor lost (#4317)", async () => {
	const [host, guest] = await Promise.all([player(), player()]);
	await flip(host.userId);
	expect(await casinoStats(host.userId)).toMatchObject({
		coinflipLosses: 0,
		coinflipTotal: 0,
		coinflipWinRate: 0,
		coinflipWins: 0,
	});

	await flip(host.userId, {
		participantId: guest.userId,
		winnerId: host.userId,
	});
	expect(await casinoStats(host.userId)).toMatchObject({
		coinflipLosses: 0,
		coinflipTotal: 1,
		coinflipWinRate: 100,
		coinflipWins: 1,
	});
	expect(await casinoStats(guest.userId)).toMatchObject({
		coinflipLosses: 1,
		coinflipTotal: 1,
		coinflipWins: 0,
	});
});
