/**
 * Fort Fortune: every error code the game answers with, its HTTP status and
 * the sentence shown to the player. One table for the server
 * (services/fortune/errors.ts) and the web's fixture mode. Zod free.
 */
import { FORTUNE_RULES } from "./fortune-catalog";

export interface FortuneErrorDef {
	message: string;
	status: 400 | 403 | 404 | 409;
}

const REGEN_MINUTES = FORTUNE_RULES.regenMs / 60_000;

export const FORTUNE_ERRORS = {
	ALREADY_CHECKED_IN: {
		message: "You already checked in today. Come back tomorrow.",
		status: 409,
	},
	CANNOT_TARGET_SELF: {
		message: "You cannot attack your own map.",
		status: 400,
	},
	CRATE_OPENED: {
		message: "You already opened that crate. Pick another one.",
		status: 409,
	},
	FORTUNE_BUSY: {
		message: "Your game changed. Please try again.",
		status: 409,
	},
	LANDMARK_DAMAGED: {
		message: "Repair this landmark before you build on it.",
		status: 409,
	},
	LANDMARK_FINISHED: {
		message: "This landmark is finished.",
		status: 409,
	},
	LANDMARK_NOT_DAMAGED: {
		message: "This landmark needs no repair.",
		status: 409,
	},
	LANDMARK_NOT_FOUND: {
		message: "This map has no such landmark.",
		status: 404,
	},
	NO_COINS: {
		message: "You do not have enough coins for that. Spin to win more.",
		status: 409,
	},
	NO_PENDING_ATTACK: {
		message: "You have no attack to play.",
		status: 409,
	},
	NO_PENDING_RAID: {
		message: "You have no raid to play.",
		status: 409,
	},
	NO_SPINS: {
		message: `You do not have enough spins. A new one comes every ${REGEN_MINUTES} minutes.`,
		status: 409,
	},
	NOT_ATTACKABLE: {
		message: "Nothing is built there. Pick another landmark.",
		status: 409,
	},
	PENDING_ACTION: {
		message: "Play your attack or raid before you spin again.",
		status: 409,
	},
	PLAYER_NOT_FOUND: {
		message: "No player with that Steam ID plays this game.",
		status: 404,
	},
	PROFILE_NOT_FOUND: {
		message: "Profile not found",
		status: 404,
	},
	TARGET_NOT_ALLOWED: {
		message:
			"You can only switch to a friend or to a player who hit you this week.",
		status: 403,
	},
	TARGET_PROTECTED: {
		message: "That player cannot be attacked right now. Pick someone else.",
		status: 409,
	},
} as const satisfies Record<string, FortuneErrorDef>;

export type FortuneErrorCode = keyof typeof FORTUNE_ERRORS;

export const FORTUNE_ERROR_CODES = Object.keys(
	FORTUNE_ERRORS
) as FortuneErrorCode[];

/**
 * Thrown by the pure rules (./fortune-board) when a move is not allowed. The
 * server turns it into its HTTP error, the fixture mode into the same answer.
 */
export class FortuneRuleError extends Error {
	readonly code: FortuneErrorCode;
	readonly status: FortuneErrorDef["status"];

	constructor(code: FortuneErrorCode) {
		super(FORTUNE_ERRORS[code].message);
		this.name = "FortuneRuleError";
		this.code = code;
		this.status = FORTUNE_ERRORS[code].status;
	}
}
