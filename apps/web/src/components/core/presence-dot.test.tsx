/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
	AwayMark,
	OnlineDot,
	PresenceDot,
	presenceLabel,
} from "@/components/core/presence-dot";
import type { Presence } from "@/components/social/types";

const PLAYING: Presence = {
	country: "HK",
	server: "MvM x1000",
	serverIp: "",
	state: "playing",
};
const AWAY: Presence = { ...PLAYING, away: true };

describe("presence (#200)", () => {
	test("AFK in game reads away, and playing again without the mark", () => {
		expect(presenceLabel(AWAY)).toBe("Away on [HK] MvM x1000");
		expect(presenceLabel(PLAYING)).toBe("Playing on [HK] MvM x1000");
		expect(presenceLabel({ ...PLAYING, country: "" })).toBe(
			"Playing on MvM x1000"
		);
		expect(presenceLabel({ ...AWAY, server: "" })).toBe("Away");
		expect(renderToStaticMarkup(<PresenceDot presence={AWAY} />)).toContain(
			"bg-amber-500"
		);
		expect(renderToStaticMarkup(<PresenceDot presence={PLAYING} />)).toContain(
			"bg-emerald-500"
		);
	});

	test("the list dot says away or online now", () => {
		const online = renderToStaticMarkup(<OnlineDot />);
		expect(online).toContain('aria-label="Online now"');
		expect(online).toContain("bg-emerald-500");
		const away = renderToStaticMarkup(<OnlineDot away />);
		expect(away).toContain('aria-label="Away"');
		expect(away).toContain("bg-amber-500");
		expect(renderToStaticMarkup(<AwayMark />)).toContain("Away");
	});

	test("away is a ring and online a full dot, so colour is not the only sign", () => {
		const ring = "mask-image:radial-gradient";
		expect(renderToStaticMarkup(<OnlineDot away />)).toContain(ring);
		expect(renderToStaticMarkup(<AwayMark />)).toContain(ring);
		expect(renderToStaticMarkup(<PresenceDot presence={AWAY} />)).toContain(
			ring
		);
		expect(renderToStaticMarkup(<OnlineDot />)).not.toContain(ring);
		expect(
			renderToStaticMarkup(<PresenceDot presence={PLAYING} />)
		).not.toContain(ring);
	});
});
