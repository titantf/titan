/// <reference types="bun" />
// What a refused write does to the page, and who is in a team of pets.
import { describe, expect, mock, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import { petWriteFailed } from "./pet-api";
import { togglePick } from "./pet-choice";

describe("a write on a pet that failed", () => {
	test("a refusal reads the page again", () => {
		const refresh = mock(() => undefined);
		petWriteFailed(
			"stadium",
			new ApiError(409, "STADIUM_HELD", "Somebody holds it."),
			refresh
		);
		petWriteFailed("feed", new ApiError(409, "PET_FULL", "Full."), refresh);
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	test("too many presses do not", () => {
		const refresh = mock(() => undefined);
		petWriteFailed("feed", new ApiError(429, "RATE_LIMITED", "Wait"), refresh);
		expect(refresh).not.toHaveBeenCalled();
	});
});

describe("a press on a pet in the picker", () => {
	const team = [{ id: "a" }, { id: "b" }];

	test("adds it while there is room, and takes it off again", () => {
		expect(togglePick(team, "c", 3)).toEqual(["a", "b", "c"]);
		expect(togglePick(team, "a", 3)).toEqual(["b"]);
		expect(togglePick(team, "c", 2)).toEqual(["a", "b"]);
	});

	test("takes the place of the other one when only one can go", () => {
		expect(togglePick([{ id: "a" }], "b", 1)).toEqual(["b"]);
		expect(togglePick([{ id: "a" }], "a", 1)).toEqual([]);
	});
});
