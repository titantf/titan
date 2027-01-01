// Which account an email address signs in to (#6675).
//   cd apps/server && bun test src/services/email/sign-in-link.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { EmailAddressModel, mongoose, ProfileModel } = await import("@hype/db");
const { auth } = await import("../../services");
const { createProfileUser } = await import("../../testing/session-users");
const { findSignInAccount } = await import("./sign-in-link");

const ADDRESS = "shared@example.test";
let seq = 0;

/** What Settings does: only the profile changes. */
const contact = (id: string, contactEmail: string) =>
	ProfileModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(id) },
		{ $set: { contactEmail } }
	);

/** A player who confirmed `ADDRESS`. */
async function confirmed(): Promise<string> {
	seq += 1;
	const { id } = await createProfileUser(
		{ auth },
		{
			name: `mailer-${seq}`,
			role: "user",
			steamId: String(76_561_198_660_000_000n + BigInt(seq)),
		}
	);
	await EmailAddressModel.create({
		address: ADDRESS,
		userId: id,
		verifiedAt: new Date(),
	});
	await contact(id, ADDRESS);
	return id;
}

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("an account that no longer uses the address does not block the one that does", async () => {
	const first = await confirmed();
	expect(await findSignInAccount(ADDRESS)).toBe(first);

	const second = await confirmed();
	expect(await findSignInAccount(ADDRESS)).toBeNull();

	await contact(first, "other@example.test");
	expect(await findSignInAccount(ADDRESS)).toBe(second);
	expect(await findSignInAccount("SHARED@example.test")).toBe(second);

	await contact(first, "");
	expect(await findSignInAccount(ADDRESS)).toBe(second);

	await contact(second, "");
	expect(await findSignInAccount(ADDRESS)).toBeNull();
});
