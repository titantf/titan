/// <reference types="bun" />

import { expect, mock, test } from "bun:test";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { coverMetadata, updateCover } = await import("./cover");

const entry = {
	cover: { alt: "The Petdex page", url: "/api/updates/media/a.png" },
	summary: "Browse all 161 pets.",
	title: "The Petdex: every pet in one place",
} as Parameters<typeof updateCover>[0];

test("an update shares its title with its whole picture beside it", async () => {
	const model = updateCover(entry);
	expect(model).toEqual({
		alt: "The Petdex: every pet in one place",
		card: {
			alt: "The Petdex: every pet in one place",
			art: { kind: "shot", src: "/api/updates/media/a.png" },
			kind: "Update",
			text: "Browse all 161 pets.",
			title: "The Petdex: every pet in one place",
		},
		src: null,
	});
	const [tags] = await coverMetadata(Promise.resolve(model));
	expect(tags?.contentType).toBe("image/png");
});

test("an update without a picture leaves the Titan mark", () => {
	expect(updateCover({ ...entry, cover: null }).card.art).toEqual({
		kind: "shot",
		src: null,
	});
});
