import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { hashBody } from "./idempotency-body";

const post = (body: FormData | string) =>
	new Request("https://titan.tf/api", { body, method: "POST" });

async function hashOf(sent: Request): Promise<string> {
	const header = (name: string) => sent.headers.get(name) ?? undefined;
	const hash = createHash("sha256");
	hashBody(hash, { header }, await sent.arrayBuffer());
	return hash.digest("hex");
}

/** The form of the gallery, as a browser sends it. */
const form = (picture: string, caption = "Hi") => {
	const data = new FormData();
	data.set("caption", caption);
	data.set("file", new File([picture], "a.png", { type: "image/png" }));
	return post(data);
};

describe("the same request (#6430)", () => {
	test("a form sent again is the same, whatever stands between its parts", async () => {
		const [first, again] = [form("picture"), form("picture")];
		const type = (sent: Request) => sent.headers.get("content-type");
		expect(type(again)).not.toBe(type(first));
		expect(await hashOf(again)).toBe(await hashOf(first));
	});

	test("another picture or caption is another request", async () => {
		const first = await hashOf(form("picture"));
		expect(await hashOf(form("another"))).not.toBe(first);
		expect(await hashOf(form("picture", "Ho"))).not.toBe(first);
	});

	test("any other body counts as it is", async () => {
		const first = await hashOf(post('{"a":1}'));
		expect(await hashOf(post('{"a":1}'))).toBe(first);
		expect(await hashOf(post('{"a":2}'))).not.toBe(first);
	});
});
