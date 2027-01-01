// The run every staff bulk action shares (./bulk.ts): an unexpected error part
// way still says which rows changed (titantf/titan#6536).
import { expect, test } from "bun:test";
import { DomainError } from "@hype/contracts/errors";

import { eachRow } from "./bulk";

test("an error part way: the rows before it, the row itself and the rest", async () => {
	const tried: string[] = [];
	const result = await eachRow(["a", "b", "c", "d", "e"], (id) => {
		tried.push(id);
		if (id === "b") {
			return Promise.resolve("already removed");
		}
		return id === "c"
			? Promise.reject(new Error("connection lost"))
			: Promise.resolve(null);
	});
	expect(tried).toEqual(["a", "b", "c"]);
	expect(result).toEqual({
		changed: ["a"],
		skipped: [
			{ id: "b", why: "already removed" },
			{ id: "c", why: "hit an error, check it and try again" },
			{ id: "d", why: "not tried after an error" },
			{ id: "e", why: "not tried after an error" },
		],
	});
});

test("an error with nothing changed yet stays an error", async () => {
	await expect(
		eachRow(["a", "b"], () => Promise.reject(new Error("connection lost")))
	).rejects.toThrow("connection lost");
});

test("a row that cannot be changed does not stop the rest", async () => {
	const result = await eachRow(["a", "b"], (id) =>
		id === "a"
			? Promise.reject(new DomainError(404, "NOT_FOUND", "Not found"))
			: Promise.resolve(null)
	);
	expect(result.changed).toEqual(["b"]);
	expect(result.skipped.map((row) => row.id)).toEqual(["a"]);
});
