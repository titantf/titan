// What the browser-only stand-ins for the site share: made-up players, the
// time they live in and the flags of `?mock=`.
import type { SiteAnswer } from "./answer";

const NOW = Date.parse("2026-12-16T12:00:00Z");
export const ago = (minutes: number) =>
	new Date(NOW - minutes * 60_000).toISOString();

export function author(n: number, name: string, level: number) {
	return {
		avatar: "",
		badge: null,
		id: `user-${n}`,
		legacyId: null,
		level,
		name,
		nameColor: "",
		plus: false,
		role: "user",
		steamId: `7656119800000000${n}`,
		username: null,
	};
}

export const VIEWER = author(1, "Scrap Baron", 42);
export const MEDIC = author(2, "Medic Main", 17);
export const PUSHER = author(3, "Payload Pusher", 88);

export const mocked = (flag: string) =>
	new URLSearchParams(window.location.search)
		.get("mock")
		?.split(",")
		.includes(flag) ?? false;

export const signedIn = () => mocked("signed-in");

export const json = (status: number, body: unknown): SiteAnswer => ({
	body: JSON.stringify(body),
	cacheControl: null,
	contentType: "application/json",
	date: null,
	requestId: "mock",
	retryAfter: null,
	status,
});
