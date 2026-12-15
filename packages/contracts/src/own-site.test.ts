import { describe, expect, test } from "bun:test";

import {
	isOwnHref,
	isOwnSiteHost,
	linkTargetProps,
	opensNewTab,
	ownSitePath,
} from "./own-site";

describe("isOwnSiteHost", () => {
	test("titan.tf, its subdomains and dev hosts are ours", () => {
		for (const host of [
			"titan.tf",
			"www.titan.tf",
			"docs.titan.tf",
			"downloads.titan.tf",
			"TITAN.TF",
			"localhost",
		]) {
			expect(isOwnSiteHost(host)).toBe(true);
		}
	});

	test("look-alike and third-party hosts are not", () => {
		for (const host of [
			"eviltitan.tf",
			"titan.tf.evil.com",
			"github.com",
			"steamcommunity.com",
		]) {
			expect(isOwnSiteHost(host)).toBe(false);
		}
	});
});

describe("isOwnHref", () => {
	test("paths, fragments, queries and our hosts stay in the tab", () => {
		for (const href of [
			"/docs",
			"#start",
			"?page=2",
			"https://titan.tf/maps",
			"https://docs.titan.tf/docs/api",
			"http://localhost:4000/docs/api",
		]) {
			expect(isOwnHref(href)).toBe(true);
		}
	});

	test("third-party, protocol-relative and other schemes are not ours", () => {
		for (const href of [
			"https://github.com/titantf/titan",
			"//titan.tf.evil.com/x",
			"mailto:support@example.com",
			"javascript:alert(1)",
			"",
		]) {
			expect(isOwnHref(href)).toBe(false);
		}
	});
});

describe("ownSitePath", () => {
	test("main-site addresses become app paths", () => {
		expect(ownSitePath("https://titan.tf/maps?x=1#y")).toBe("/maps?x=1#y");
		expect(ownSitePath("https://www.titan.tf/")).toBe("/");
		expect(ownSitePath("/rules")).toBe("/rules");
	});

	test("other subdomains and third parties keep their full address", () => {
		expect(ownSitePath("https://docs.titan.tf/docs/api")).toBeNull();
		expect(ownSitePath("https://github.com/titantf")).toBeNull();
		expect(ownSitePath("//titan.tf/x")).toBeNull();
	});
});

describe("new tab rule", () => {
	test("only third-party web addresses open a new tab", () => {
		expect(opensNewTab("https://discord.gg/titan")).toBe(true);
		expect(opensNewTab("https://docs.titan.tf/docs/api")).toBe(false);
		expect(opensNewTab("/docs")).toBe(false);
		expect(opensNewTab("mailto:a@example.com")).toBe(false);
	});

	test("linkTargetProps adds target and rel for third parties only", () => {
		expect(linkTargetProps("https://titan.tf/rules")).toEqual({});
		expect(linkTargetProps("https://store.steampowered.com/app/440")).toEqual({
			rel: "noopener noreferrer",
			target: "_blank",
		});
	});
});
