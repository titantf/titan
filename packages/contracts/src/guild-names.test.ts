// The owner's guild name rule (guilds.md item 1): no "Titan", "Official" or
// "Staff" in any spelling a reader would take for it.
import { describe, expect, test } from "bun:test";

import {
	GUILD_NAME_BANNED_MESSAGE,
	guildNameProblem,
	guildNameSkeleton,
	guildTagReserved,
	hasBannedGuildWord,
} from "./guild-names";
import {
	createGuildSchema,
	guildNameSchema,
	newGuildTagSchema,
	staffGuildRenameSchema,
} from "./guilds";

const refused = (name: string) => {
	const result = guildNameSchema.safeParse(name);
	return (
		!result.success &&
		result.error.issues.some((i) => i.message === GUILD_NAME_BANNED_MESSAGE)
	);
};

describe("guild name rule", () => {
	test("the owner's three words, any case", () => {
		for (const name of [
			"Titan",
			"titan clan",
			"TITAN Squad",
			"Official Guild",
			"The Staff",
			"Titan Official Staff",
			"Titans",
			"Staffers",
		]) {
			expect([name, refused(name)]).toEqual([name, true]);
		}
	});

	test("split by spaces or spelled with look-alike digits", () => {
		for (const name of [
			"T1tan",
			"Tit an",
			"T i t a n",
			"7itan",
			"0fficial",
			"Offic1al",
			"0ff1c14l",
			"Off icial",
			"St4ff",
			"5taff",
			"Sta ff",
			"5 7 4 f f",
			"Moderator",
			"M0derat0r Team",
		]) {
			expect([name, refused(name)]).toEqual([name, true]);
		}
	});

	test("admin and hype only as whole words", () => {
		for (const name of [
			"Admin",
			"The Admins",
			"Adm1n Squad",
			"Hype",
			"Team Hype",
		]) {
			expect([name, refused(name)]).toEqual([name, true]);
		}
		for (const name of ["Badminton Club", "Hyperion", "Hyped Up"]) {
			expect([name, refused(name)]).toEqual([name, false]);
		}
	});

	test("ordinary names pass", () => {
		for (const name of [
			"Kings",
			"The Red Team",
			"Night Owls 2",
			"Tiny Tanks",
		]) {
			expect(guildNameSchema.safeParse(name).success).toBe(true);
			expect(guildNameProblem(name)).toBeNull();
		}
	});

	test("one rule for the server schemas and the web dialog", () => {
		expect(guildNameProblem("  T1tan  ")).toBe(GUILD_NAME_BANNED_MESSAGE);
		expect(guildNameProblem("ab")).toBe("Use 3 to 32 characters");
		expect(guildNameProblem("Bad!")).toBe(
			"Letters, numbers and single spaces only"
		);
		expect(
			createGuildSchema.safeParse({
				color: "#ef4444",
				emblem: "crown",
				name: "Official Kings",
				tag: "kng",
			}).success
		).toBe(false);
		// The staff rename uses the same schema: staff cannot set it either.
		expect(
			staffGuildRenameSchema.safeParse({ name: "Staff Room", reason: "rename" })
				.success
		).toBe(false);
	});

	test("skeleton folds case, digits and l", () => {
		expect(guildNameSkeleton("0FF1C14L")).toBe("officiai");
		expect(guildNameSkeleton("Official")).toBe("officiai");
		expect(hasBannedGuildWord("Tiny Tanks")).toBe(false);
	});
});

describe("guild tag rule", () => {
	test("tags that pose as staff, the brand or Valve are refused", () => {
		for (const tag of [
			"7ITAN",
			"TIT4N",
			"T1T4N",
			"TTN",
			"77N",
			"ST4FF",
			"57AFF",
			"STAF",
			"4DMIN",
			"4DM1N",
			"ADMN",
			"M0D",
			"MOD1",
			"RNOD",
			"DEV",
			"D3V",
			"DEVS",
			"0FF1C",
			"VALVE",
			"V4LV3",
			"VAC",
			"V4C",
			"TF2",
			"tf2",
		]) {
			expect([tag, guildTagReserved(tag)]).toEqual([tag, true]);
			expect([tag, newGuildTagSchema.safeParse(tag).success]).toEqual([
				tag,
				false,
			]);
			// The staff rename uses the same rule.
			expect([
				tag,
				staffGuildRenameSchema.safeParse({ reason: "rename", tag }).success,
			]).toEqual([tag, false]);
		}
	});

	test("ordinary tags pass", () => {
		for (const tag of ["TOP", "KNG", "RED", "T1", "T77", "MODE", "HYPER"]) {
			expect([tag, newGuildTagSchema.safeParse(tag).success]).toEqual([
				tag,
				true,
			]);
		}
	});
});
