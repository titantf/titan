// The names Login with Titan gives other sites (#4181). The real answer is
// tested in routes/login-with-titan.test.ts.
import { describe, expect, test } from "bun:test";

import { plainUserinfo } from "./openid-userinfo";

const request = new Request("https://titan.tf/api/auth/oauth2/userinfo");
const read = async (claims: Record<string, unknown>) =>
	(await (
		await plainUserinfo(request, Response.json(claims))
	).json()) as unknown;

describe("plainUserinfo", () => {
	test("splits the parts from the name without its codes", async () => {
		expect(
			await read({
				family_name: "Fox",
				given_name: "<#ef8141>Big Red",
				name: "<#ef8141>Big Red Fox",
				sub: "1",
			})
		).toEqual({
			family_name: "Fox",
			given_name: "Big Red",
			name: "Big Red Fox",
			sub: "1",
		});
	});

	test("one word left has no parts", async () => {
		expect(
			await read({
				family_name: "Fox",
				given_name: "<#ef8141>",
				name: "<#ef8141> Fox",
				sub: "1",
			})
		).toEqual({ name: "Fox", sub: "1" });
	});

	test("other answers pass untouched", async () => {
		for (const claims of [
			{ name: "scout main", sub: "1" },
			{ name: "<#ef8141>", sub: "1" },
			{ sub: "1" },
		]) {
			const answer = Response.json(claims);
			// biome-ignore lint/performance/noAwaitInLoops: one answer at a time
			expect(await plainUserinfo(request, answer)).toBe(answer);
		}
		const refused = Response.json({ error: "invalid_token" }, { status: 401 });
		expect(await plainUserinfo(request, refused)).toBe(refused);
		const other = Response.json({ name: "<#ef8141>Fox" });
		expect(
			await plainUserinfo(new Request("https://titan.tf/api/auth/jwks"), other)
		).toBe(other);
	});
});
