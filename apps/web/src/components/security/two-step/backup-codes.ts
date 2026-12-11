// Backup codes: 10 one-time codes for when the phone is not at hand.
// Format (a design decision, see HANDOFF): 10 characters shown as two groups
// of five, "K7M2Q-9TXRD", capital letters and digits only, so a code can be
// read out and typed on any keyboard. better-auth already writes them as
// `xxxxx-xxxxx`; its default alphabet mixes upper and lower case, which the
// server replaces through `backupCodeOptions.customBackupCodesGenerate`.

/** Characters of one code, without the dash. */
export const BACKUP_CODE_CHARS = 10;
const GROUP = BACKUP_CODE_CHARS / 2;
/** Codes made per set (better-auth default). */
export const BACKUP_CODE_COUNT = 10;
/** At this many codes left (or fewer) the page asks to make new ones. */
export const BACKUP_CODES_LOW = 2;

/**
 * The alphabet the server should draw codes from: no 0/O, 1/I/L, so a code
 * copied by hand from paper has no look-alikes.
 */
export const BACKUP_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const NOT_CODE_CHAR = /[^A-Z0-9]/gu;
const BACKUP_CODE = /^[A-Z0-9]{5}-[A-Z0-9]{5}$/u;

/**
 * What the backup code field holds after the browser hands us `raw`: capital
 * letters and digits, cut to 10, with the dash put in after the fifth. So
 * "k7m2q9txrd", "K7M2Q 9TXRD" and "k7m2q-9txrd" all become "K7M2Q-9TXRD".
 */
export function formatBackupCode(raw: string): string {
	const chars = raw
		.toUpperCase()
		.replace(NOT_CODE_CHAR, "")
		.slice(0, BACKUP_CODE_CHARS);
	return chars.length > GROUP
		? `${chars.slice(0, GROUP)}-${chars.slice(GROUP)}`
		: chars;
}

/** A full backup code in the shown format. */
export const isBackupCode = (value: string): boolean => BACKUP_CODE.test(value);

export type BackupCodesLevel = "none" | "low" | "ok";

/** How the page talks about the codes that are left. */
export function backupCodesLevel(left: number): BackupCodesLevel {
	if (left <= 0) {
		return "none";
	}
	return left <= BACKUP_CODES_LOW ? "low" : "ok";
}

/**
 * The text file behind "Download": plain lines a player can print. `madeOn`
 * is an already formatted date, so this stays free of clocks and locales.
 */
export function backupCodesFile({
	account,
	codes,
	madeOn,
}: {
	account: string;
	codes: readonly string[];
	madeOn: string;
}): string {
	return [
		"titan.tf backup codes",
		`Account: ${account}`,
		`Made on: ${madeOn}`,
		"",
		"Each code works once. Use one when you cannot open your",
		"authenticator app. Keep this file where only you can read it.",
		"",
		...codes.map((code, i) => `${String(i + 1).padStart(2, " ")}. ${code}`),
		"",
		"Making new codes in Settings, Security turns these off.",
		"",
	].join("\r\n");
}

/** The codes as one block for the clipboard, one per line. */
export const backupCodesClipboard = (codes: readonly string[]): string =>
	codes.join("\n");
