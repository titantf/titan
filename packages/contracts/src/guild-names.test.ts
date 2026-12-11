// The owner's guild name rule (guilds.md item 1): no "Titan", "Official" or
// "Staff" in any spelling a reader would take for it.
import { describe, expect, test } from "bun:test";

import {
	GUILD_NAME_BANNED_MESSAGE,
	guildNameProblem,
	guildNameSkeleton,
	hasBannedGuildWord,
} from "./guild-names";
import {
	createGuildSchema,
	guildNameSchema,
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
