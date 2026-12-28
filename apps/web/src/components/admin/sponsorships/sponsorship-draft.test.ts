import { describe, expect, test } from "bun:test";

import { type Draft, editsOf } from "./sponsorship-draft";

const OPENED: Draft = {
	description: "Payload on Titan",
	link: "https://www.youtube.com/watch?v=abcdefghijk",
	rewardGems: "",
	server: "",
	status: "pending",
	youtubeHandle: "TitanClips",
};

describe("editsOf", () => {
	test("sends only what was changed, so gems another recorded meanwhile stay", () => {
		expect(editsOf(OPENED, { ...OPENED, server: "Titan #1" })).toEqual({
			server: "Titan #1",
		});
		expect(editsOf(OPENED, { ...OPENED })).toEqual({});
	});

	test("every field can be changed; no gems is null", () => {
		expect(
			editsOf(
				{ ...OPENED, rewardGems: "900" },
				{
					description: "Koth",
					link: "https://youtu.be/bbbbbbbbbbb",
					rewardGems: "",
					server: "Titan #2",
					status: "rejected",
					youtubeHandle: "@TitanClipsHD",
				}
			)
		).toEqual({
			description: "Koth",
			link: "https://youtu.be/bbbbbbbbbbb",
			rewardGems: null,
			server: "Titan #2",
			status: "rejected",
			youtubeHandle: "@TitanClipsHD",
		});
		expect(editsOf(OPENED, { ...OPENED, rewardGems: "2500" })).toEqual({
			rewardGems: 2500,
		});
	});
});
