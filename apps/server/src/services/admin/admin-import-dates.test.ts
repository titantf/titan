// bun test apps/server/src/services/admin
// Users as the legacy import wrote them: 247k user rows carry createdAt
// 1970-01-01 (the PHP "unknown") and their profiles have no joinedAt. The
// staff console showed them as "Joined 1 Jan 1970, 57 years ago"; the
// service now sends null and the console prints "Unknown".
import { describe, expect, test } from "bun:test";
import { ProfileModel, UserModel } from "@hype/db";

import { makeUser, setupAdminDatabase } from "./admin.fixtures";
import { getUserDetail, searchUsers } from "./users";

setupAdminDatabase();

/** A user reshaped through the driver the way the import stored it. */
async function importedUser() {
	const u = await makeUser();
	await UserModel.collection.updateOne(
		{ _id: u.id },
		{ $set: { createdAt: new Date(0) } }
	);
	await ProfileModel.collection.updateOne(
		{ userId: u.id },
		{ $unset: { joinedAt: "" } }
	);
	return u;
}

describe("imported users without a join date", () => {
	test("the user list sends null for the epoch createdAt and the missing joinedAt", async () => {
		const u = await importedUser();
		const found = await searchUsers({ limit: 10, page: 1, q: u.name });
		const row = found.items.find((i) => i.id === String(u.id));
		expect(row).toBeDefined();
		expect(row?.createdAt).toBeNull();
		expect(row?.joinedAt).toBeNull();
	});

	test("a real join date still shows", async () => {
		const u = await makeUser();
		const joined = new Date("2019-03-02T10:00:00.000Z");
		await ProfileModel.collection.updateOne(
			{ userId: u.id },
			{ $set: { joinedAt: joined } }
		);
		const found = await searchUsers({ limit: 10, page: 1, q: u.name });
		const row = found.items.find((i) => i.id === String(u.id));
		expect(row?.joinedAt?.toISOString()).toBe(joined.toISOString());
		expect(row?.createdAt).toBeInstanceOf(Date);
	});

	test("the user detail sends null too", async () => {
		const u = await importedUser();
		const detail = await getUserDetail(u.id, { id: "x", role: "root" });
		expect(detail?.user.createdAt).toBeNull();
		expect(detail?.profile?.joinedAt).toBeNull();
	});
});
