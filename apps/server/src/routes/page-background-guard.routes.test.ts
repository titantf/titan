// HTTP refusals of /api/page-background: sign-in, bans, the origin check,
// the byte and pixel caps, what is not a picture, animation, the per-account
// rate limits, and that no refusal echoes the bytes it was sent.
import { describe, expect, test } from "bun:test";

import {
	PAGE_BACKGROUND_ERROR_CODES as CODES,
	PAGE_BACKGROUND_LIMITS as LIMITS,
	PAGE_BACKGROUND_FIELD,
} from "@hype/contracts/page-background";

import {
	ban,
	call,
	exhaustLimit,
	expectError,
	makeUser,
	registerPageBackgroundSuite,
	saved,
	stored,
	upload,
} from "../services/page-background/testing/kit";
import {
	animatedWebp,
	NOT_PICTURES,
	PLANTED,
	png,
	pngClaiming,
	pngSized,
} from "../services/page-background/testing/pictures";

registerPageBackgroundSuite();

describe("who may", () => {
	test("signed out: GET, PUT and DELETE are 401", async () => {
		await expectError(await call("GET"), 401, "UNAUTHORIZED");
		await expectError(await upload(null, png(16, 16)), 401, "UNAUTHORIZED");
		await expectError(await call("DELETE"), 401, "UNAUTHORIZED");
	});

	test("banned: PUT and DELETE are 403 and nothing changes", async () => {
		const user = await makeUser();
		await saved(user, png(40, 20));
		const before = await stored(user);
		await ban(user);
		await expectError(await upload(user, png(16, 16)), 403, "FORBIDDEN");
		await expectError(await call("DELETE", user), 403, "FORBIDDEN");
		expect(await stored(user)).toEqual(before);
	});

	test("a write without the site's Origin is refused as CSRF", async () => {
		const user = await makeUser();
		await expectError(
			await upload(user, png(16, 16), { origin: false }),
			403,
			"CSRF"
		);
		await expectError(
			await upload(user, png(16, 16), {
				headers: { origin: "https://evil.example" },
			}),
			403,
			"CSRF"
		);
		await expectError(
			await call("DELETE", user, { origin: false }),
			403,
			"CSRF"
		);
		expect(await stored(user)).toBeNull();
	});
});

describe("what is refused", () => {
	test("not a picture, whatever the declared type: 415", async () => {
		const user = await makeUser();
		for (const { bytes, name } of NOT_PICTURES) {
			// biome-ignore lint/performance/noAwaitInLoops: one upload at a time on one account (rate limits), so a failure names its input
			const message = await expectError(
				await upload(user, bytes, { name: "x.png", type: "image/png" }),
				415,
				CODES.notAPicture
			);
			expect([name, message]).toEqual([
				name,
				"Use a PNG, JPG or WebP picture.",
			]);
		}
		expect(await stored(user)).toBeNull();
	});

	test("SVG sent as an SVG: 415", async () => {
		const user = await makeUser();
		const svg = NOT_PICTURES.find((p) => p.name === "SVG")?.bytes;
		await expectError(
			await upload(user, svg ?? new Uint8Array(), {
				name: "x.svg",
				type: "image/svg+xml",
			}),
			415,
			CODES.notAPicture
		);
	});

	test("animated PNG and WebP: 422", async () => {
		const user = await makeUser();
		await expectError(
			await upload(user, png(16, 16, { animated: true })),
			422,
			CODES.animated
		);
		await expectError(
			await upload(user, animatedWebp(), { type: "image/webp" }),
			422,
			CODES.animated
		);
		expect(await stored(user)).toBeNull();
	});

	test("over the pixel cap or the edge, by the header alone: 422", async () => {
		const user = await makeUser();
		for (const [width, height] of [
			[40_000, 40_000],
			[3840, 2161],
			[LIMITS.inputEdge + 1, 16],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one upload at a time on one account (rate limits), so a failure names its input
			await expectError(
				await upload(user, pngClaiming(width, height)),
				422,
				CODES.dimensions
			);
		}
		expect(await stored(user)).toBeNull();
	});

	test("a file over the upload cap: 413 with the picture's code", async () => {
		const user = await makeUser();
		await expectError(
			await upload(user, pngSized(LIMITS.uploadBytes + 1)),
			413,
			CODES.tooLarge
		);
	});

	test("a body over the route's limit: 413 before it is read", async () => {
		const user = await makeUser();
		await expectError(
			await upload(user, pngSized(LIMITS.bodyBytes + 1)),
			413,
			"PAYLOAD_TOO_LARGE"
		);
	});

	test("no file in the field: 400", async () => {
		const user = await makeUser();
		const form = new FormData();
		form.append(PAGE_BACKGROUND_FIELD, "not a file");
		await expectError(
			await call("PUT", user, { form }),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("no refusal echoes what was sent", async () => {
		const user = await makeUser();
		const planted = new TextEncoder().encode(`<svg>${PLANTED}</svg>`);
		const res = await upload(user, planted, { name: `${PLANTED}.png` });
		expect(res.status).toBe(415);
		expect(await res.text()).not.toContain(PLANTED);
	});
});

describe("rate limits, per account", () => {
	for (const [name, run] of [
		["upload", (u) => upload(u, png(16, 16))],
		["remove", (u) => call("DELETE", u)],
		["read", (u) => call("GET", u)],
	] as const satisfies readonly [
		"read" | "remove" | "upload",
		(user: Awaited<ReturnType<typeof makeUser>>) => Promise<Response>,
	][]) {
		test(`${name}: 429 with Retry-After, another account is not held`, async () => {
			const user = await makeUser();
			const other = await makeUser();
			await exhaustLimit(name, user);
			const res = await run(user);
			expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
			await expectError(res, 429, "RATE_LIMITED");
			expect((await run(other)).status).toBeLessThan(300);
		});
	}
});
