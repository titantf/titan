// Pure auth policy: role ordering, trusted origins per environment, and the
// Better Auth HTTP paths the app blocks.
import { describe, expect, test } from "bun:test";

import { isBlockedAuthPath, linkedProvidersEnabled } from "../src/index";
import {
	DEV_NATIVE_ORIGINS,
	getTrustedOrigins,
	nativeReturnProtocols,
} from "../src/lib/origins";
import {
	hasRole,
	highestRole,
	outranks,
	roles,
	STAFF_ROLE_PATTERN,
} from "../src/lib/roles";

const env = {
	BETTER_AUTH_URL: "https://api.example.com/api/auth",
	CORS_ORIGIN: "https://example.com",
	TRUSTED_ORIGINS: " https://a.example.com, ,https://example.com ",
};

describe("roles", () => {
	test("highestRole picks the top of a comma list and ignores junk", () => {
		expect(highestRole("admin,mod")).toBe("admin");
		expect(highestRole("mod, root")).toBe("root");
		expect(highestRole("superuser")).toBe("user");
		expect(highestRole(null)).toBe("user");
		expect(highestRole("")).toBe("user");
	});

	test("hasRole follows user < mod < admin < root", () => {
		expect(hasRole("mod", "mod")).toBe(true);
		expect(hasRole("mod", "admin")).toBe(false);
		expect(hasRole("admin", "mod")).toBe(true);
		expect(hasRole("user,admin", "admin")).toBe(true);
		expect(hasRole("root", "admin")).toBe(true);
		expect(hasRole(undefined, "mod")).toBe(false);
	});

	test("outranks and STAFF_ROLE_PATTERN handle comma lists", () => {
		expect(outranks("admin", "mod")).toBe(true);
		expect(outranks("admin", "admin,mod")).toBe(false);
		expect(outranks("mod", "user")).toBe(true);
		expect(outranks("root", "root")).toBe(false);
		for (const role of ["mod", "admin", "root", "user,mod", "admin, user"]) {
			expect(STAFF_ROLE_PATTERN.test(role)).toBe(true);
		}
		for (const role of ["user", "", "moderator", "superadmin"]) {
			expect(STAFF_ROLE_PATTERN.test(role)).toBe(false);
		}
	});

	test("mod/admin statements stay minimal", () => {
		expect(roles.mod.statements).toEqual({ session: [], user: ["ban"] });
		expect(roles.admin.statements).toEqual({
			session: ["revoke"],
			user: ["ban"],
		});
		expect(roles.root.statements.user).toContain("set-role");
	});
});

describe("trusted origins", () => {
	test("development trusts web, hype://, titan-desktop://auth and Expo Go / Metro", () => {
		const list = getTrustedOrigins({ ...env, NODE_ENV: "development" });
		expect(list).toEqual([
			"https://example.com",
			"https://api.example.com",
			"https://a.example.com",
			"hype://",
			"titan-desktop://auth",
			...DEV_NATIVE_ORIGINS,
		]);
	});

	test("production excludes exp:// and Metro", () => {
		const list = getTrustedOrigins({ ...env, NODE_ENV: "production" });
		expect(list).toContain("hype://");
		expect(list).toContain("titan-desktop://auth");
		expect(list).not.toContain("exp://");
		expect(list).not.toContain("http://localhost:8081");
		expect(nativeReturnProtocols({ NODE_ENV: "production" })).toEqual(
			new Set(["hype:"])
		);
		expect(nativeReturnProtocols({ NODE_ENV: "development" }).has("exp:")).toBe(
			true
		);
	});

	test("includeNative: false returns only web origins", () => {
		const list = getTrustedOrigins(
			{ ...env, NODE_ENV: "development" },
			{ includeNative: false }
		);
		expect(list).not.toContain("hype://");
		expect(list).not.toContain("exp://");
	});
});

describe("blocked Better Auth paths", () => {
	test("admin plugin and account-editing paths are 404 over HTTP", () => {
		for (const path of [
			"/admin/set-role",
			"/admin/ban-user",
			"/admin/list-user-sessions",
			"/update-user",
			"/delete-user",
			"/set-password",
			"/list-sessions",
			"/revoke-session",
			"/revoke-sessions",
			"/revoke-other-sessions",
			"/expo-authorization-proxy",
			// Discord and GitHub link to an account; they never sign anyone in.
			"/sign-in/social",
		]) {
			expect(isBlockedAuthPath(path)).toBe("not-found");
		}
	});

	test("Steam cannot be unlinked; Discord and GitHub only through the settings route", () => {
		expect(isBlockedAuthPath("/unlink-account", { providerId: "steam" })).toBe(
			"forbidden"
		);
		for (const providerId of ["discord", "github"]) {
			expect(isBlockedAuthPath("/unlink-account", { providerId })).toBe(
				"not-found"
			);
		}
		expect(isBlockedAuthPath("/link-social")).toBeNull();
		expect(isBlockedAuthPath("/get-session")).toBeNull();
		expect(isBlockedAuthPath("/sign-in/steam")).toBeNull();
	});
});

describe("linked providers", () => {
	test("each provider is on only with both of its keys", () => {
		expect(linkedProvidersEnabled({})).toEqual({
			discord: false,
			github: false,
		});
		expect(
			linkedProvidersEnabled({
				DISCORD_CLIENT_ID: "1",
				DISCORD_CLIENT_SECRET: "s",
				GITHUB_CLIENT_ID: "Iv1",
			})
		).toEqual({ discord: true, github: false });
		expect(
			linkedProvidersEnabled({
				GITHUB_CLIENT_ID: "Iv1",
				GITHUB_CLIENT_SECRET: "s",
			})
		).toEqual({ discord: false, github: true });
	});
});
