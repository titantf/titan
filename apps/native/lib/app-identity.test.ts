/// <reference types="bun" />
// native-app-identity-template-assets: the store build ships titan.tf's name,
// icons, splash and an Android notification icon — not the Expo template's.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const IMAGES = join(ROOT, "assets/images");

/** sha256 of the Expo template's icon / splash / adaptive layers / favicon. */
const TEMPLATE_HASHES = new Set([
	"119462bb78eb240a65c869fc067ee599639b3cb5a41953f25c07b17d2a8c7e0f",
	"5f4c0a732b6325bf4071d9124d2ae67e037cb24fcc9c482ef82bea742109a3b8",
	"9e3d0315a33c6799de601dd34cd8bf8cc3a8d16f3bf75592baec2ceb7240b391",
	"fb139c2dee362ebf2070e23b96da6fc0d43f8492de38b8af1fd7223e19b5861d",
	"6371fc2c12e33ad2215a86c281db3d682a81bebe7c957a842c13b8bf00cceb83",
	"a4e030697a7571b3e95d31860e4da55d2f98e5e861e2b55e414f45a8556828ba",
]);

interface ExpoJson {
	expo: {
		android: { adaptiveIcon: Record<string, string> };
		icon: string;
		name: string;
		plugins: (string | [string, Record<string, unknown>])[];
		web: { favicon: string };
	};
}

const config = (
	JSON.parse(readFileSync(join(ROOT, "app.json"), "utf8")) as ExpoJson
).expo;
const plugin = (name: string) =>
	(
		config.plugins.find((p) => Array.isArray(p) && p[0] === name) as
			| [string, Record<string, unknown>]
			| undefined
	)?.[1] ?? {};

/** PNG width/height and colour type from the IHDR chunk. */
function png(path: string) {
	const buf = readFileSync(join(ROOT, path));
	expect(buf.subarray(1, 4).toString()).toBe("PNG");
	return {
		alpha: buf[25] === 6 || buf[25] === 4,
		hash: createHash("sha256").update(buf).digest("hex"),
		height: buf.readUInt32BE(20),
		width: buf.readUInt32BE(16),
	};
}

describe("app identity", () => {
	test("home-screen name is titan.tf", () => {
		expect(config.name).toBe("titan.tf");
	});

	test("no template images are shipped or left behind", () => {
		const images = [
			config.icon,
			config.web.favicon,
			...Object.entries(config.android.adaptiveIcon)
				.filter(([key]) => key.endsWith("Image"))
				.map(([, value]) => value),
			String(plugin("expo-splash-screen").image),
		];
		for (const image of images) {
			expect(TEMPLATE_HASHES.has(png(image).hash), image).toBe(false);
		}
		expect(readdirSync(IMAGES).filter((f) => f.includes("react-logo"))).toEqual(
			[]
		);
		expect(config.android.adaptiveIcon.backgroundColor).not.toBe("#E6F4FE");
	});

	test("store icon is 1024² and opaque (App Store rejects alpha)", () => {
		const icon = png(config.icon);
		expect([icon.width, icon.height]).toEqual([1024, 1024]);
		expect(icon.alpha).toBe(false);
	});

	test("Android gets a white-on-transparent notification icon", () => {
		const icon = String(plugin("expo-notifications").icon ?? "");
		expect(icon).not.toBe("");
		expect(existsSync(join(ROOT, icon))).toBe(true);
		expect(png(icon).alpha).toBe(true);
	});

	test("the splash has a dark variant", () => {
		const dark = plugin("expo-splash-screen").dark as { image?: string };
		expect(dark.image).toBeTruthy();
		expect(existsSync(join(ROOT, String(dark.image)))).toBe(true);
	});

	test("the not-found screen is the app's own", () => {
		const screen = readFileSync(join(ROOT, "app/+not-found.tsx"), "utf8");
		expect(screen).toContain("StateView");
		expect(screen).not.toContain("🤔");
	});
});
