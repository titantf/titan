// HTTP tests of an event whose main host deleted their account (#6098): staff
// still edit it, and the host stays until staff pick another player.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { EventForEdit } from "@hype/contracts/events";

import {
	call,
	db,
	errorCode,
	makeUser,
	type TestUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const { EventFeeSettingsModel, EventModel, mongoose, ProfileModel, UserModel } =
	db;

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

const body = (over: Record<string, unknown> = {}) => ({
	endAt: at(3 * HOUR),
	startAt: at(2 * HOUR),
	title: "Game night",
	...over,
});

let admin: TestUser;
let mod: TestUser;
let gone: TestUser;
let id: string;

const save = (user: TestUser, over: Record<string, unknown>) =>
	call("PATCH", `/api/events/${id}`, user, body(over));

const stored = async () => {
	const event = await EventModel.findById(id).lean();
	return { host: String(event?.hostId), title: event?.title };
};

beforeAll(async () => {
	await mongoose.connection.asPromise();
	// The event fee has its own tests (./event-fee.test.ts).
	await EventFeeSettingsModel.create({ gems: 0 });
	admin = await makeUser("admin");
	mod = await makeUser("mod");
}, 60_000);

beforeEach(async () => {
	gone = await makeUser();
	const res = await call(
		"POST",
		"/api/events",
		gone,
		body({ coHostIds: [mod.id] })
	);
	expect(res.status).toBe(201);
	({ id } = (await res.json()) as { id: string });
	// What an account deletion leaves: the host's id and no SteamID.
	await ProfileModel.deleteOne({ userId: gone.id });
	await UserModel.deleteOne({ _id: gone.id });
	await EventModel.updateOne({ _id: id }, { $set: { hostSteamId: null } });
});

afterAll(tearDown, 60_000);

describe("an event whose host has no account any more", () => {
	test("staff save it with the host the form sends back", async () => {
		const form = await call("GET", `/api/events/${id}/edit`, admin);
		expect(form.status).toBe(200);
		const { host, hostId } = (await form.json()) as EventForEdit;
		expect({ host, hostId }).toEqual({ host: null, hostId: gone.id });

		expect((await save(admin, { hostId, title: "Fixed" })).status).toBe(200);
		expect(await stored()).toEqual({ host: gone.id, title: "Fixed" });
		expect((await save(mod, { hostId, title: "Again" })).status).toBe(200);
		expect(await stored()).toEqual({ host: gone.id, title: "Again" });
	});

	test("another host still has to be a player here", async () => {
		const nobody = String(new mongoose.Types.ObjectId());
		const refused = await save(admin, { hostId: nobody });
		expect(refused.status).toBe(404);
		expect(await errorCode(refused)).toBe("NOT_FOUND");
		expect(await stored()).toEqual({ host: gone.id, title: "Game night" });

		expect((await save(admin, { hostId: admin.id })).status).toBe(200);
		expect((await stored()).host).toBe(admin.id);
	});
});
