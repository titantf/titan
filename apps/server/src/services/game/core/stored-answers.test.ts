// Answers from a stored row (./stored-answers.ts#answerExisting): duplicate,
// CONFLICT for a changed body and SEQ_REWIND for a seq reused by a new boot.
import { describe, expect, test } from "bun:test";

import { answerExisting } from "./stored-answers";

const row = {
	bootId: "boot-1",
	code: "CAPPED",
	payloadHash: "h1",
	result: { granted: 3 },
	status: "applied" as const,
};

describe("answerExisting", () => {
	test("the same body is a duplicate carrying the stored outcome", () => {
		expect(answerExisting("i:1", row, "h1", "boot-1")).toEqual({
			code: "CAPPED",
			id: "i:1",
			original: "applied",
			result: { granted: 3 },
			status: "duplicate",
		});
	});

	test("a different body of the same boot is a conflict", () => {
		expect(answerExisting("i:1", row, "h2", "boot-1")).toMatchObject({
			code: "CONFLICT",
			status: "rejected",
		});
		expect(answerExisting("i:1", row, "h2")).toMatchObject({
			code: "CONFLICT",
		});
	});

	test("a different body from a newer boot is a seq rewind", () => {
		expect(answerExisting("i:1", row, "h2", "boot-2")).toMatchObject({
			code: "SEQ_REWIND",
			status: "rejected",
		});
	});

	test("a duplicate without stored code, message or result leaves them out", () => {
		expect(
			answerExisting("i:2", { payloadHash: "h", status: "rejected" }, "h")
		).toEqual({
			id: "i:2",
			original: "rejected",
			result: undefined,
			status: "duplicate",
		});
	});
});
