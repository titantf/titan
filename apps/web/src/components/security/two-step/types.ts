// Data shapes of two-step verification (an authenticator app code plus
// backup codes). They follow better-auth 1.7.12's `twoFactor` plugin where it
// has an answer (`POST /two-factor/enable` returns `{ totpURI, backupCodes }`,
// `verify-totp` and `verify-backup-code` take `{ code, trustDevice }`, the
// error codes below are its own). What the plugin does not store or return is
// marked "new": Engineering adds it. Move this file to `@hype/contracts` when
// the routes land.
import type { ProtectionChoices } from "./protection";

/** The QR code as modules, drawn by the view (no QR library in the web app). */
export interface QrMatrix {
	/** `size` strings of `size` characters: "1" is a dark module, "0" a light one. */
	rows: string[];
	/** Modules per side (21 to 177), without the quiet zone. */
	size: number;
}

/**
 * Answer of "turn on" (better-auth `POST /two-factor/enable`, plus `qr`).
 * The setup key the player can type by hand is the `secret` of `totpURI`.
 * Nothing is on yet: the first code (`verify-totp`) turns it on, and the
 * backup codes are shown after that.
 */
export interface TwoStepSetup {
	/** 10 codes, each works once. Shown once, never sent again. */
	backupCodes: string[];
	/** New: the modules of the QR code for `totpURI`. */
	qr: QrMatrix;
	/** `otpauth://totp/titan.tf:<name>?secret=<base32>&issuer=…&digits=6&period=30` */
	totpURI: string;
}

/**
 * A device that skips the sign-in code (better-auth "trust device", 30 days).
 * New: the plugin keeps only a random id, the user and the expiry, so the
 * name, browser and dates here need their own fields.
 */
export interface RememberedDevice {
	browser: string;
	country?: string | null;
	/** The device the player is using now. */
	current: boolean;
	/** The code is asked again after this date. */
	expiresAt: string;
	id: string;
	lastUsedAt: string;
	mobile: boolean;
	/** The nickname from Settings, Sessions ("" when not set). */
	name: string;
	os: string;
	rememberedAt: string;
}

/** A "lost my phone" request that is waiting (new, see HANDOFF). */
export interface RecoveryRequest {
	/** "Chrome on Windows · Singapore": where it was asked from. */
	from: string;
	id: string;
	/** Two-step verification is removed at this time unless cancelled. */
	removesAt: string;
	requestedAt: string;
	/** The support ticket that carries the request. */
	ticketId: string;
}

/** Everything Settings, Security shows (new: `GET /api/core/two-step`). */
export interface TwoStepStatus {
	backupCodesLeft: number;
	backupCodesTotal: number;
	devices: RememberedDevice[];
	/** `user.twoFactorEnabled` of better-auth. */
	enabled: boolean;
	enabledAt: string | null;
	/** The last time a code or a backup code was accepted. */
	lastUsedAt: string | null;
	protection: ProtectionChoices;
	recovery: RecoveryRequest | null;
	/** Staff (moderator and up) must keep it on. */
	required: boolean;
}

/** What the player typed into the prompt. */
export interface VerifyRequest {
	code: string;
	/** "totp": the 6 digits of the app. "backup": one backup code. */
	kind: "totp" | "backup";
	/** Sign-in only: skip the code on this device for 30 days (`trustDevice`). */
	rememberDevice: boolean;
}

/** better-auth's two-factor error codes that reach the prompt. */
export type TwoStepErrorCode =
	| "INVALID_CODE"
	| "INVALID_BACKUP_CODE"
	| "ACCOUNT_TEMPORARILY_LOCKED"
	| "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"
	| "INVALID_TWO_FACTOR_COOKIE";

/**
 * A refused code. `triesLeft` and `lockedUntil` are new: the plugin answers
 * with the code only. Without them the prompt says "try again later".
 */
export interface VerifyFailure {
	code: TwoStepErrorCode;
	lockedUntil?: string;
	triesLeft?: number;
}

/** Who is at the sign-in step (signed in with Steam, code still missing). */
export interface TwoStepPlayer {
	avatar: string;
	name: string;
}
