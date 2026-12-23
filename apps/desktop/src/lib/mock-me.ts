// Browser mock of the signed-in account.
import type { Account } from "./types";

/** `big-balances`: amounts past 10,000, which the site shows short. */
const mockBalances = (
	scenarios: ReadonlySet<string>
): Record<string, number> =>
	scenarios.has("big-balances")
		? { credits: 123_456_789, gems: 48_250, luckycoins: 12_904, tokens: 3 }
		: { credits: 125_050, gems: 340, luckycoins: 12, tokens: 3 };

/** `age-unanswered`: a new account; `age-under16`: one that said so before. */
function mockBracket(scenarios: ReadonlySet<string>) {
	if (scenarios.has("age-unanswered")) {
		return null;
	}
	return scenarios.has("age-under16") ? "under16" : "18plus";
}

/** The account; `staff` makes it a moderator. */
export const createMockMe = (scenarios: ReadonlySet<string>): Account => ({
	age: { bracket: mockBracket(scenarios) },
	balances: mockBalances(scenarios),
	// `worn-look`: dressed up (#1604); the chat's players in site/mock-api.ts.
	flair: scenarios.has("worn-look")
		? { backdrop: "backdrop-dusk", frame: "frame-ring", hat: "hat-party" }
		: null,
	level: 42,
	levelProgress: 0.64,
	// `playing` (mock-game.ts): in a game on the first mock server (#758).
	playing: scenarios.has("playing")
		? { address: "203.0.113.10:27015", country: "SG", server: "Titan SEA #1" }
		: null,
	plus: true,
	unreadNotifications: 3,
	user: {
		id: "u1",
		image: null,
		name: "Heavy Weapons Guy",
		role: scenarios.has("staff") ? "mod" : "user",
		steamId: "76561198000000000",
	},
});
