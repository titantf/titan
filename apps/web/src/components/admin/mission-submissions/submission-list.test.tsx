/// <reference types="bun" />

// The browser puts its remembered status back after the first paint: rows of
// another height for it moved the page (#5643).
import { expect, test } from "bun:test";
import type { MissionSubmissionResult } from "@hype/contracts/mission-submissions";
import { renderToStaticMarkup } from "react-dom/server";

import { SubmissionRows } from "./submission-list";
import { STATUS_CHIPS } from "./submission-text";

const loading = (status: MissionSubmissionResult) =>
	renderToStaticMarkup(
		<SubmissionRows
			error={null}
			items={[]}
			loading
			onRetry={() => undefined}
			status={status}
		/>
	);

test("the missions load in the same place whatever the status", () => {
	const pending = loading("pending");
	expect(pending).toContain("h-28");
	for (const { value } of STATUS_CHIPS) {
		expect(loading(value)).toBe(pending);
	}
});
