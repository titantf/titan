// The check of GitHub's token (job-token.ts), with keys of the test's own.
import { beforeAll, describe, expect, test } from "bun:test";

import { createJobTokenCheck } from "./job-token";
import { createSigner, jobClaims, type Signer } from "./testing/job-tokens";

let github: Signer;
let stranger: Signer;

beforeAll(async () => {
	github = await createSigner("key-1");
	// The same key id, but not GitHub's key.
	stranger = await createSigner("key-1");
});

const seconds = () => Math.floor(Date.now() / 1000);

async function accepts(
	token: string,
	fetchKeys = () => Promise.resolve<unknown>({ keys: [github.publicKey] })
): Promise<boolean> {
	return await createJobTokenCheck({ fetchKeys })(`Bearer ${token}`);
}

describe("the item data job's token", () => {
	test("a run of our workflow on main is let in", async () => {
		expect(await accepts(await github.sign(jobClaims()))).toBe(true);
	});

	test("someone else's signature is refused", async () => {
		expect(await accepts(await stranger.sign(jobClaims()))).toBe(false);
	});

	test.each([
		["another audience", { aud: "https://example.com" }],
		["several audiences", { aud: ["https://titan.tf", "https://example.com"] }],
		["another issuer", { iss: "https://example.com" }],
		["another repository", { repository: "someone/titan" }],
		["another branch", { ref: "refs/heads/feature" }],
		["a pull request", { ref: "refs/pull/1/merge" }],
		[
			"another workflow",
			{
				workflow_ref: "titantf/titan/.github/workflows/ci.yml@refs/heads/main",
			},
		],
		[
			"our workflow from another branch",
			{
				workflow_ref:
					"titantf/titan/.github/workflows/tf2-data.yml@refs/heads/feature",
			},
		],
		["no workflow", { workflow_ref: undefined }],
		["no end", { exp: undefined }],
		["no start", { iat: undefined }],
	])("a token for %s is refused", async (_name, claims) => {
		expect(
			await accepts(await github.sign({ ...jobClaims(), ...claims }))
		).toBe(false);
	});

	test("a token that ended, or starts later, is refused", async () => {
		const ended = { ...jobClaims(), exp: seconds() - 5, iat: seconds() - 300 };
		const later = { ...jobClaims(), iat: seconds() + 600 };
		expect(await accepts(await github.sign(ended))).toBe(false);
		expect(await accepts(await github.sign(later))).toBe(false);
	});

	test("a token signed with a password or not at all is refused", async () => {
		const [header = "", payload = "", signature = ""] = (
			await github.sign(jobClaims())
		).split(".");
		const withAlg = (alg: string) =>
			Buffer.from(JSON.stringify({ alg, kid: "key-1", typ: "JWT" })).toString(
				"base64url"
			);
		expect(await accepts(`${withAlg("HS256")}.${payload}.${signature}`)).toBe(
			false
		);
		expect(await accepts(`${withAlg("none")}.${payload}.${signature}`)).toBe(
			false
		);
		expect(await accepts(`${header}.${payload}.`)).toBe(false);
	});

	test("anything that is not a bearer token is refused", async () => {
		const check = createJobTokenCheck({
			fetchKeys: () => Promise.resolve({ keys: [github.publicKey] }),
		});
		const token = await github.sign(jobClaims());
		for (const header of [
			undefined,
			"",
			token,
			`Basic ${token}`,
			"Bearer a.b",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one check at a time
			expect(await check(header)).toBe(false);
		}
	});

	test("when GitHub's keys cannot be read, nobody is let in", async () => {
		const token = await github.sign(jobClaims());
		expect(await accepts(token, () => Promise.reject(new Error("down")))).toBe(
			false
		);
		expect(await accepts(token, () => Promise.resolve("not keys"))).toBe(false);
		expect(await accepts(token, () => Promise.resolve({ keys: [] }))).toBe(
			false
		);
	});

	test("made-up key ids do not make the server ask GitHub again and again", async () => {
		let asked = 0;
		const check = createJobTokenCheck({
			fetchKeys: () => {
				asked += 1;
				return Promise.resolve({ keys: [github.publicKey] });
			},
		});
		const unknown = await createSigner("key-2");
		const token = await unknown.sign(jobClaims());
		expect(await check(`Bearer ${token}`)).toBe(false);
		expect(await check(`Bearer ${token}`)).toBe(false);
		expect(asked).toBe(1);
		expect(await check(`Bearer ${await github.sign(jobClaims())}`)).toBe(true);
		expect(asked).toBe(1);
	});
});
