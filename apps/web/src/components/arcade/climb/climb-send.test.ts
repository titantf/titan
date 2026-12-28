/// <reference types="bun" />
// What the server's answer means for a finished climb: counted, refused for
// good, or kept to send again.
import { expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { sentError, statusOf } from "./climb-send";

const answer = (status: number, code: string) =>
	sentError(new ApiError(status, code, "test")).kind;

test("no answer, a busy or a broken server keeps the run", () => {
	expect(sentError(new TypeError("Failed to fetch")).kind).toBe("waiting");
	expect(answer(503, "OUTCOME_UNKNOWN")).toBe("waiting");
	expect(answer(429, "RATE_LIMITED")).toBe("waiting");
	expect(answer(409, "IN_PROGRESS")).toBe("waiting");
});

test("signed out or signed in as somebody else keeps the run", () => {
	expect(answer(401, "UNAUTHORIZED")).toBe("waiting");
	expect(answer(403, "CLIMB_RUN_NOT_YOURS")).toBe("waiting");
});

test("a run the server already counted is stored", () => {
	expect(answer(409, "CLIMB_RUN_FINISHED")).toBe("stored");
	expect(answer(409, "IDEMPOTENT_REPLAY_UNAVAILABLE")).toBe("stored");
});

test("a refused run is not sent again", () => {
	expect(answer(422, "CLIMB_REPLAY_REJECTED")).toBe("refused");
	expect(answer(410, "CLIMB_RUN_EXPIRED")).toBe("refused");
});

test("a run that was sent again says what became of it", () => {
	const reason = () => "Why.";
	const lost = sentError(new TypeError("Failed to fetch"));
	expect(statusOf(lost, reason)).toEqual({
		kept: true,
		kind: "unsaved",
		why: "Why.",
	});
	const refused = sentError(new ApiError(410, "CLIMB_RUN_EXPIRED", "test"));
	expect(statusOf(refused, reason)).toEqual({
		kept: false,
		kind: "unsaved",
		why: "Why.",
	});
	const counted = sentError(new ApiError(409, "CLIMB_RUN_FINISHED", "test"));
	expect(statusOf(counted, reason)).toEqual({ kind: "stored" });
});
