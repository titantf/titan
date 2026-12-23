// Age checks (CEO, 7 Dec 2026): the site is for players aged 16 and over;
// the casino, crates, the arcade and real-money purchases are for 18 and
// over. Each player answers once and the answer is stored on their user row
// (`ageBracket`, with the time of each confirmation). Zod-free, for client
// bundles (the request schema is in apps/server routes/core/age.ts).

/**
 * Where a player's answers put them:
 * - `under16`: said they are under 16. They cannot use the site; staff see
 *   the flag on the user. Nothing is deleted automatically.
 * - `16plus`: confirmed 16 or older, has not answered the 18+ question.
 * - `under18`: 16 or older, said they are under 18 at the 18+ gate. The
 *   casino, crates, the arcade and card checkouts are hidden for them.
 * - `18plus`: confirmed 18 or older.
 * `null`: no answer yet (a new account, or one a game server created): every
 * signed-in action waits for the 16+ confirmation.
 */
export const AGE_BRACKETS = ["under16", "16plus", "under18", "18plus"] as const;
export type AgeBracket = (typeof AGE_BRACKETS)[number];

/**
 * Stored like a bracket, never sent to clients (they get `null`): said "I'm
 * under 18" in the game's 18+ question (#1447) before answering the 16+
 * question. It does not say 16 or older, so the site still asks that first;
 * "16 or older" then makes it `under18`, and 18 or older stays closed.
 */
export const MINOR_IN_GAME = "minor";
/** What `user.ageBracket` can hold. */
export type StoredAgeBracket = AgeBracket | typeof MINOR_IN_GAME;

/** The answers of the in-game 18+ question (game event `casino.age.answer`). */
export const IN_GAME_AGE_ANSWERS = ["18plus", "under18"] as const;
export type InGameAgeAnswer = (typeof IN_GAME_AGE_ANSWERS)[number];

/** What `POST /api/core/age` accepts: one answer to one question. */
export const AGE_ANSWERS = ["16plus", "under16", "18plus", "under18"] as const;
export type AgeAnswer = (typeof AGE_ANSWERS)[number];

/** A player's age answers as `/api/core/me` returns them. */
export interface AgeStatus {
	/** When they confirmed 18 or older (ISO), or null. */
	adultConfirmedAt: string | null;
	bracket: AgeBracket | null;
	/** When they confirmed 16 or older (ISO), or null. */
	confirmedAt: string | null;
}

export const isAgeBracket = (value: unknown): value is AgeBracket =>
	typeof value === "string" &&
	(AGE_BRACKETS as readonly string[]).includes(value);

/** The stored answer of a user row (`null`: none yet, or not a known value). */
export const storedAgeBracket = (value: unknown): StoredAgeBracket | null =>
	isAgeBracket(value) || value === MINOR_IN_GAME ? value : null;

/** True once the player confirmed 16 or older (the site is usable). */
export const isAgeConfirmed = (bracket: unknown): boolean =>
	bracket === "16plus" || bracket === "under18" || bracket === "18plus";

/** True only for a confirmed 18 or older. */
export const isAdult = (bracket: unknown): boolean => bracket === "18plus";

/** True for a player who said they are under 18 (or under 16): 18+ features are hidden. */
export const isMinor = (bracket: unknown): boolean =>
	bracket === "under16" || bracket === "under18" || bracket === MINOR_IN_GAME;

/**
 * The bracket an answer moves a player to from `current`, or null when the
 * answer is not allowed from there. Answers are final: under 16 and under 18
 * stay (staff can clear them), and an answer already given is a no-op.
 */
export function nextAgeBracket(
	current: StoredAgeBracket | null,
	answer: AgeAnswer
): AgeBracket | null {
	if (current === answer) {
		return current;
	}
	switch (answer) {
		case "16plus":
			if (current === null) {
				return "16plus";
			}
			if (current === MINOR_IN_GAME) {
				return "under18";
			}
			// Already past the 16+ question: keep what they have.
			return current === "under16" ? null : current;
		case "under16":
			return current === null || current === MINOR_IN_GAME ? "under16" : null;
		case "18plus":
			return current === null || current === "16plus" ? "18plus" : null;
		case "under18":
			return current === "16plus" ? "under18" : null;
		default:
			return null;
	}
}

/**
 * What an answer to the in-game 18+ question stores, or null when it is not
 * allowed (an answer already given is final, as on the website). Unlike the
 * website, the game asks it without the 16+ question first: "under 18" is then
 * kept as `MINOR_IN_GAME`.
 */
export function nextInGameAgeBracket(
	current: StoredAgeBracket | null,
	answer: InGameAgeAnswer
): StoredAgeBracket | null {
	if (answer === "under18") {
		if (current === null) {
			return MINOR_IN_GAME;
		}
		if (isMinor(current)) {
			return current;
		}
	}
	return nextAgeBracket(current, answer);
}

/** The error code when a signed-in player has not confirmed 16 or older. */
export const AGE_REQUIRED_CODE = "AGE_CONFIRMATION_REQUIRED";
/**
 * The error code when a limited in-game session (signed in from the game's
 * MOTD) gives any answer but "16 or older". "Under 16" and "under 18" are
 * final and "18 or older" is an adult declaration, so they need the full
 * Steam sign-in on the website.
 */
export const AGE_NEEDS_FULL_SIGN_IN_CODE = "AGE_ANSWER_NEEDS_FULL_SIGN_IN";
/** The error code of an 18+ feature for a player without the 18+ confirmation. */
export const ADULT_REQUIRED_CODE = "ADULT_CONFIRMATION_REQUIRED";
