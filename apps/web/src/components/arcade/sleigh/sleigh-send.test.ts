/// <reference types="bun" />
// What the server's answer means for a finished run: counted, refused for
// good, or kept to send again.
import { expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { sentError, statusOf } from "./sleigh-send";

const answer = (status: number, code: string) =>
	sentError(new ApiError(status, code, "test"));

const reason = () => "Why.";

test("no answer, or signed out, keeps the run to send again", () => {
	const kept = { kept: true, kind: "unsaved", why: "Why." } as const;
	const lost = sentError(new TypeError("Failed to fetch"));
	expect(statusOf(lost, reason)).toEqual(kept);
	expect(statusOf(answer(503, "OUTCOME_UNKNOWN"), reason)).toEqual(kept);
	expect(statusOf(answer(401, "UNAUTHORIZED"), reason)).toEqual(kept);
	expect(statusOf(answer(403, "SLEIGH_RUN_NOT_YOURS"), reason)).toEqual(kept);
});

test("a refused run no longer promises to be sent again (#4620)", () => {
	for (const refused of [
		answer(410, "SLEIGH_RUN_EXPIRED"),
		answer(422, "SLEIGH_REPLAY_REJECTED"),
	]) {
		expect(statusOf(refused, reason)).toEqual({
			kept: false,
			kind: "unsaved",
			why: "Why.",
		});
	}
});

test("a run the server already counted is stored", () => {
	for (const code of ["SLEIGH_RUN_FINISHED", "IDEMPOTENT_REPLAY_UNAVAILABLE"]) {
		expect(statusOf(answer(409, code), reason)).toEqual({ kind: "stored" });
	}
});
