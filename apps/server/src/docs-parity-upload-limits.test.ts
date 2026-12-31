// The API page (apps/fumadocs/content/docs/api/index.mdx) names every upload
// with its own body limit, and the largest page of a table. This keeps them in
// step with the server.
// Pure: no database.
import { describe, expect, test } from "bun:test";

import { MAX_PAGE } from "@hype/contracts/pagination";
import { playerContractBoardQuerySchema } from "@hype/contracts/player-contracts";
import { HOST_UPLOAD_BODY_BYTES } from "@hype/contracts/staff-server-hosts";

import { UPLOAD_BODY_LIMITS } from "./app";
import { doc } from "./testing/docs";

/** A size on the API page: "**1600 KiB**". */
const KIB = /\*\*\d+ KiB\*\*/g;

describe("api docs", () => {
	test("largest page: the usual one, and the lower one of some routes", () => {
		const accepts = (page: number) =>
			playerContractBoardQuerySchema.safeParse({ page }).success;
		expect([accepts(1000), accepts(1001)]).toEqual([true, false]);
		expect(doc("api/index.mdx")).toContain(
			`the largest \`page\` is ${MAX_PAGE.toLocaleString("en-US")}, or 1,000 on some routes`
		);
	});

	test("body limits: every upload with its own", () => {
		const page = doc("api/index.mdx");
		const uploads = [
			...UPLOAD_BODY_LIMITS,
			[
				"/api/servers/admin/hosts/{id}/files/upload",
				HOST_UPLOAD_BODY_BYTES,
			] as const,
		];
		for (const [path, bytes] of uploads) {
			// The words from this path back to the size before it.
			const before = page.split(`\`${path}\``)[0] ?? "";
			expect(before.length, path).toBeLessThan(page.length);
			expect(before.match(KIB)?.at(-1), path).toBe(`**${bytes / 1024} KiB**`);
		}
	});
});
