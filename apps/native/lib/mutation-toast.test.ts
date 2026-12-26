/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { mutationErrorCopy } from "./mutation-toast";
import { ApiError, RequestTimeoutError } from "./request";

describe("mutation error toast", () => {
	test("transient failures offer Try again without promising the action was kept", () => {
		const copy = mutationErrorCopy(new TypeError("Network request failed"));
		expect(copy.actionLabel).toBe("Try again");
		expect(copy.description).not.toContain("not lost");
		expect(copy.announcement).toContain("Could not reach titan.tf");
	});

	test("an action that counted before is not called a failure", () => {
		const copy = mutationErrorCopy(
			new ApiError(409, "IDEMPOTENT_REPLAY_UNAVAILABLE", "Cannot be replayed")
		);
		expect(copy.label).toBe("This already went through");
		expect(copy.actionLabel).toBeUndefined();
	});

	test("final errors show (and announce) the server message, no retry", () => {
		const copy = mutationErrorCopy(
			new ApiError(409, "FAVORITES_LIMIT", "You can favourite up to 50 servers")
		);
		expect(copy.actionLabel).toBeUndefined();
		expect(copy.label).toBe("You can favourite up to 50 servers");
		expect(copy.announcement).toBe(copy.label);
	});

	test("server answers keep their meaning instead of 'check your connection'", () => {
		const unknown = mutationErrorCopy(
			new ApiError(
				503,
				"OUTCOME_UNKNOWN",
				"Could not confirm",
				undefined,
				undefined,
				2000
			)
		);
		expect(unknown.label).toBe("Couldn't confirm this went through");
		expect(unknown.actionLabel).toBe("Try again");
		expect(unknown.announcement).not.toContain("connection");

		const limited = mutationErrorCopy(
			new ApiError(
				429,
				"RATE_LIMITED",
				"Slow down",
				undefined,
				undefined,
				30_000
			)
		);
		expect(limited.label).toBe("Slow down");
		expect(limited.description).toBe("Wait 30 s before trying again.");
		expect(limited.actionLabel).toBeUndefined();

		const down = mutationErrorCopy(
			new ApiError(502, "HTTP_502", "Bad Gateway")
		);
		expect(down.label).toBe("titan.tf is having trouble");

		const slow = mutationErrorCopy(new RequestTimeoutError(20_000));
		expect(slow.label).toBe("titan.tf took too long to answer");
		expect(slow.actionLabel).toBe("Try again");
	});
});
