// Signing in again in the same browser (#5813): what goes along to the new
// session, and what does not.
import { beforeEach, describe, expect, test } from "bun:test";
import { moveSession } from "@hype/auth/lib/move-session";
import {
	DeviceSessionModel,
	mongoose,
	WebPushSubscriptionModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { loadProof, recordProof } from "../two-step/proofs";

setupTestDb("move-session");
beforeEach(clearTestDatabase);

const newId = () => String(new mongoose.Types.ObjectId());

let browsers = 0;
const turnOn = (sessionId: string, userId: string) => {
	browsers += 1;
	return WebPushSubscriptionModel.create({
		auth: "a",
		endpoint: `https://fcm.googleapis.com/send/${browsers}`,
		p256dh: "p",
		sessionId,
		userId,
	});
};

const browsersOf = (sessionId: string) =>
	WebPushSubscriptionModel.countDocuments({ sessionId });

describe("moveSession", () => {
	test("the device name and the notifications go along", async () => {
		const [from, to, userId] = [newId(), newId(), newId()];
		await DeviceSessionModel.create({
			browser: "Chrome",
			name: "Desk",
			os: "Windows",
			sessionId: from,
			userId,
		});
		await turnOn(from, userId);
		await moveSession({ from, to, userId });
		const device = await DeviceSessionModel.findOne({ sessionId: to }).lean();
		expect(device).toMatchObject({
			browser: "Chrome",
			country: "",
			name: "Desk",
			os: "Windows",
		});
		expect(String(device?.userId)).toBe(userId);
		expect(await browsersOf(to)).toBe(1);
		expect(await browsersOf(from)).toBe(0);
	});

	test("the two-step check stays with the old session", async () => {
		const [from, to, userId] = [newId(), newId(), newId()];
		await recordProof({ sessionId: from, userId }, null);
		await moveSession({ from, to, userId });
		expect(await loadProof(from, userId)).not.toBeNull();
		expect(await loadProof(to, userId)).toBeNull();
		// A device without a name of its own gets its row when it comes by.
		expect(await DeviceSessionModel.countDocuments({})).toBe(0);
	});

	test("another player's rows stay where they are", async () => {
		const [from, to, userId, other] = [newId(), newId(), newId(), newId()];
		await DeviceSessionModel.create({
			name: "Not yours",
			sessionId: from,
			userId: other,
		});
		await turnOn(from, other);
		await moveSession({ from, to, userId });
		expect(await DeviceSessionModel.countDocuments({ sessionId: to })).toBe(0);
		expect(await browsersOf(from)).toBe(1);
	});
});
