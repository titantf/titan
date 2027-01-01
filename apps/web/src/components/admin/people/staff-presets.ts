/**
 * Role presets of the /admin/staff grant form and the rules the server
 * applies on save (apps/server services/admin/staff.ts `flagsForRole`):
 * the role's own letter is added (`o` moderator, `b` admin, `z` owner) and
 * letters of a higher role are dropped. The presets follow the shared staff
 * sync spec (docs/game/STAFF-SYNC.md); an owner edits the ticks after.
 */
import type { StaffInput, StaffMeta } from "@hype/contracts/admin";

import { parseStaffFlags } from "./sourcemod-flags";

export type StaffRoleKey = "admin" | "mod" | "root";

/** The flag letter that makes each role on the website. */
export const ROLE_FLAG: Record<StaffRoleKey, string> = {
	admin: "b",
	mod: "o",
	root: "z",
};

const RANK: StaffRoleKey[] = ["mod", "admin", "root"];

/** Flags and immunity a new grant of the role starts with. */
export const ROLE_PRESETS: Record<
	StaffRoleKey,
	{ immunity: number; letters: string }
> = {
	admin: { immunity: 80, letters: "abcdefgjk" },
	mod: { immunity: 50, letters: "acdejko" },
	root: { immunity: 100, letters: "z" },
};

/** The role an edit started from; the server refuses to undo a newer one. */
export const seenRole = (role: StaffMeta): StaffInput["seen"] => ({
	expiresAt: role.expiresAt,
	flags: role.flags,
	servers: role.servers,
});

/** The flags shown as checkboxes, in SourceMod order (custom 2, 3 and 5 unused). */
export const FLAG_ORDER: readonly string[] = [..."abcdefghijklmnortz"];

/** "Kick players" for `c`. */
export const flagWord = (letter: string): string =>
	parseStaffFlags(letter).allows[0]?.label ?? letter;

/** `role`: set by the role, `higher`: needs a higher role, `free`: up to the owner. */
export function roleFlagState(
	role: StaffRoleKey,
	letter: string
): "free" | "higher" | "role" {
	if (ROLE_FLAG[role] === letter) {
		return "role";
	}
	const higher = RANK.slice(RANK.indexOf(role) + 1).map((r) => ROLE_FLAG[r]);
	return higher.includes(letter) ? "higher" : "free";
}

const ROLE_WORD = { admin: "admin", mod: "moderator" } as const;

/** Titan+ comes with every staff role, so its two flags say nothing about the rights. */
const PLUS_FLAGS = "rt";

/**
 * A grant's rights in a few words, against its role's preset: "Standard admin
 * rights", "Standard admin rights and 2 more", or "Custom admin rights" when
 * something of the preset is missing.
 */
export function staffRightsName(raw: string | null | undefined): string {
	const { allows, root } = parseStaffFlags(raw);
	if (root) {
		return "All rights";
	}
	if (allows.length === 0) {
		return "No game server rights";
	}
	const held = allows
		.map((a) => a.letter)
		.filter((l) => !PLUS_FLAGS.includes(l));
	const role = (["admin", "mod"] as const).find((r) =>
		held.includes(ROLE_FLAG[r])
	);
	if (!role) {
		return "Custom rights";
	}
	const preset = ROLE_PRESETS[role].letters;
	if (![...preset].every((l) => held.includes(l))) {
		return `Custom ${ROLE_WORD[role]} rights`;
	}
	// An admin has a moderator's commands anyway.
	const more = held.filter(
		(l) => !preset.includes(l) && l !== ROLE_FLAG.mod
	).length;
	const name = `Standard ${ROLE_WORD[role]} rights`;
	return more > 0 ? `${name} and ${more} more` : name;
}

/** The letters the server will store for `role` (own letter in, higher out). */
export function lettersForRole(role: StaffRoleKey, letters: string): string {
	const kept = FLAG_ORDER.filter(
		(l) => letters.includes(l) && roleFlagState(role, l) === "free"
	);
	return [...kept, ROLE_FLAG[role]].sort().join("");
}

/** The stored form, "abcdefgjk:80" (no number for immunity 0). */
export function formatGrantFlags(
	role: StaffRoleKey,
	letters: string,
	immunity: number
): string {
	const n = Math.max(0, Math.min(100, Math.round(immunity)));
	const out = lettersForRole(role, letters);
	return n > 0 ? `${out}:${n}` : out;
}
