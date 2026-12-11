/// <reference types="bun" />
// The two sample pages that weigh the most in the bundle report
// (scripts/webperf/bundle-budget.ts), run as production runs them: each one
// answers 404 before it renders anything. preview-gate.test.ts checks the gate
// in the source of every dev-only route; this runs two of them.
import { afterEach, describe, expect, test } from "bun:test";

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const { default: AuctionsPreviewPage } = await import(
	"@/app/(site)/auctions-preview/page"
);
const { default: LookPreviewPage } = await import(
	"@/app/(site)/look-preview/page"
);

const env = process.env as Record<string, string | undefined>;
const realNodeEnv = env.NODE_ENV;

/** The digest of what `run` throws or rejects with, or null when it renders. */
async function digestOf(run: () => unknown): Promise<string | null> {
	try {
		await run();
		return null;
	} catch (error) {
		return (error as { digest?: string }).digest ?? String(error);
	}
}

afterEach(() => {
	env.NODE_ENV = realNodeEnv;
});

describe("the sample pages answer 404 in production", () => {
	test("/look-preview", async () => {
		env.NODE_ENV = "production";
		expect(await digestOf(() => LookPreviewPage())).toBe(NOT_FOUND_DIGEST);
	});

	test("/auctions-preview", async () => {
		env.NODE_ENV = "production";
		const page = () =>
			AuctionsPreviewPage({ searchParams: Promise.resolve({}) });
		expect(await digestOf(page)).toBe(NOT_FOUND_DIGEST);
	});

	test("outside production both render their sample board", async () => {
		env.NODE_ENV = "development";
		expect(await digestOf(() => LookPreviewPage())).toBeNull();
		const page = () =>
			AuctionsPreviewPage({ searchParams: Promise.resolve({}) });
		expect(await digestOf(page)).toBeNull();
	});
});
