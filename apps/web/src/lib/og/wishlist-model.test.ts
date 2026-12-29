/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import type { PlayerBanHistory } from "@hype/contracts/public-bans";
import type { PlayerWishlist } from "@hype/contracts/wishlist";

import type { ProfileRead } from "@/lib/seo-schema-social";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { loadWishlist, wishlistCard } = await import("./wishlist-model");

const player = (isPrivate = false) =>
	({
		isPrivate,
		user: {
			avatar: "https://avatars.steamstatic.com/a_full.jpg",
			name: "#ff0000Heavy",
			steamId: "76561198000000001",
		},
	}) as unknown as ProfileRead;

const list = (...names: string[]) =>
	({
		items: names.map((name) => ({
			item: { image: `/assets/${name}.png`, name, quality: "Common" },
		})),
	}) as unknown as PlayerWishlist;

const NO_BANS: PlayerBanHistory = { active: false, items: [], total: 0 };
const OPEN = { bans: NO_BANS };

describe("wishlistCard", () => {
	test("the first item leads, three stand beside it", () => {
		const card = wishlistCard(
			player(),
			list("Pan", "Hat", "Cap", "Gem", "Ace"),
			OPEN
		);
		expect(card).toMatchObject({
			alt: "Heavy's wishlist on titan.tf: 5 items, first Pan, Hat, Cap",
			facts: [{ label: "Items", value: "5" }],
			person: { name: "Heavy" },
			text: "Pan, Hat, Cap, 2 more",
		});
		expect(card?.art).toMatchObject({
			items: [
				{ src: "/assets/Pan.png" },
				{ src: "/assets/Hat.png" },
				{ src: "/assets/Cap.png" },
				{ src: "/assets/Gem.png" },
			],
			kind: "items",
			lead: true,
		});
	});

	test("one item is said as one", () => {
		expect(wishlistCard(player(), list("Pan"), OPEN)).toMatchObject({
			facts: [{ label: "Item", value: "1" }],
			text: "Pan",
		});
	});

	test("no card for an empty list, a private profile or a banned player", () => {
		const banned = {
			bans: {
				active: true,
				items: [{ allServers: true, status: "active" }],
				total: 1,
			} as unknown as PlayerBanHistory,
		};
		expect(wishlistCard(player(), list(), OPEN)).toBeNull();
		expect(wishlistCard(player(true), list("Pan"), OPEN)).toBeNull();
		expect(wishlistCard(player(), list("Pan"), banned)).toBeNull();
		expect(wishlistCard(player(), list("Pan"), { bans: null })).toBeNull();
	});

	test("a segment that is no player is answered without a read", async () => {
		expect(await loadWishlist(undefined)).toBeNull();
		expect(await loadWishlist("me")).toBeNull();
	});
});
