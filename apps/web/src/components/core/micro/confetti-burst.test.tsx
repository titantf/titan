import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";

import { ConfettiBurst } from "./confetti-burst";

describe("ConfettiBurst on the server", () => {
	test("renders no random pieces, so hydration has nothing to mismatch", () => {
		const first = renderToString(<ConfettiBurst count={26} spread={110} />);
		const second = renderToString(<ConfettiBurst count={26} spread={110} />);
		expect(first).not.toContain("<i");
		expect(first).not.toContain("--x");
		expect(first).toBe(second);
		expect(first).toContain('class="confetti"');
	});
});
