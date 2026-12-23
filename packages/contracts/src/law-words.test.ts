import { expect, test } from "bun:test";

import { contractWords } from "./law-words";

test("contractWords: a stored quest goal reads as daily contracts", () => {
	expect(contractWords("Complete Quests")).toBe("Complete daily contracts");
	expect(contractWords("Complete Quests: 3 quests")).toBe(
		"Complete 3 daily contracts"
	);
	expect(contractWords("Complete Quests: 1 quest")).toBe(
		"Complete 1 daily contract"
	);
});

test("contractWords: every other text stays as it is", () => {
	for (const text of ["", "Quest for Glory", "Complete Quests with a friend"]) {
		expect(contractWords(text)).toBe(text);
	}
});
