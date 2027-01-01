// The values one chat event keeps for all who read it (no database).
import { expect, test } from "bun:test";

import { type ChatLiveEntry, memoOf } from "./hub";

test("a line is built once, and again only after a failed build", async () => {
	const entry: ChatLiveEntry = {
		event: { id: "1", kind: "delete" },
		memo: new Map(),
		seq: 1,
	};
	let builds = 0;
	const line = () =>
		memoOf(entry, "game", () => {
			builds += 1;
			return builds === 1
				? Promise.reject(new Error("no database"))
				: Promise.resolve("line");
		});
	// Two servers ask at the same moment: one build, and both hear it failed.
	const failed = await Promise.allSettled([line(), line()]);
	expect(failed.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
	expect(builds).toBe(1);

	expect(await line()).toBe("line");
	expect(await line()).toBe("line");
	expect(builds).toBe(2);
});
