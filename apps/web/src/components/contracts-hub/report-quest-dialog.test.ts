/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	QUEST_REPORT_LABELS,
	QUEST_REPORT_MAX,
	QUEST_REPORT_REASONS,
} from "@hype/contracts/contract-time";

import { reportMax } from "./report-quest-dialog";

describe("the most a player can write about a contract (#5192)", () => {
	test("with the reason in front, staff read all of it", () => {
		for (const reason of QUEST_REPORT_REASONS) {
			const line = `${QUEST_REPORT_LABELS[reason]}: ${"x".repeat(reportMax(reason))}`;
			expect(line).toHaveLength(QUEST_REPORT_MAX);
		}
	});

	test("before a reason is picked, only the limit of the report counts", () => {
		expect(reportMax("")).toBe(QUEST_REPORT_MAX);
	});
});
