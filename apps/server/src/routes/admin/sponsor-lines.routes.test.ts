// Sponsor lines over HTTP (#99): moderators book and remove, only admins
// approve, and the chat page's slot is empty for everyone it is not for.
import { describe, expect, test } from "bun:test";
import type {
	SponsorSlot,
	StaffSponsorLine,
} from "@hype/contracts/sponsor-lines";
import { ProfileModel, UserModel } from "@hype/db";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const PATH = "/api/admin/sponsor-lines";
const DAY_MS = 86_400_000;

const booking = () => ({
	endsAt: new Date(Date.now() + DAY_MS).toISOString(),
	href: "https://example.com/titan",
	note: "",
	price: "Example price",
	sponsor: "Example",
	startsAt: new Date(Date.now() - DAY_MS).toISOString(),
	surfaces: ["site"],
	text: "Example text.",
});

describe("sponsor lines", () => {
	test("a moderator books, an admin approves, the slot fills and empties", async () => {
		const player = await makeUser("user");
		await UserModel.updateOne({ _id: player.id }, { ageBracket: "18plus" });
		const slot = async (user?: typeof player) => {
			const res = await call("GET", "/api/chat/sponsor", { user });
			expect(res.status).toBe(200);
			expect(res.headers.get("cache-control")).toBe("no-store");
			return ((await res.json()) as SponsorSlot).line;
		};

		expect((await call("GET", PATH, { user: player })).status).toBe(403);
		const made = await call("POST", PATH, {
			body: booking(),
			user: staff.mod,
		});
		expect(made.status).toBe(201);
		const { id, revision } = (await made.json()) as StaffSponsorLine;
		expect(await slot(player)).toBeNull();

		const approve = (user: typeof player) =>
			call("POST", `${PATH}/${id}/approve`, { body: { revision }, user });
		expect((await approve(staff.mod)).status).toBe(403);
		expect((await approve(staff.admin)).status).toBe(200);
		expect((await slot(player))?.id).toBe(id);
		expect(await slot()).toBeNull();

		await ProfileModel.updateOne(
			{ steamId: player.steamId },
			{ plusUntil: new Date(Date.now() + DAY_MS) }
		);
		expect(await slot(player)).toBeNull();
		await ProfileModel.updateOne(
			{ steamId: player.steamId },
			{ plusUntil: null }
		);

		const removed = await call("POST", `${PATH}/${id}/remove`, {
			body: { reason: "Breaks the rules" },
			user: staff.mod,
		});
		expect(removed.status).toBe(200);
		expect(await slot(player)).toBeNull();
	});
});
