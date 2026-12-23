/// <reference types="bun" />

// The one picture of a player and the level beside the name (#432): fire and
// flair come from here, and the levels of a page are read in one request.

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { LEVEL_TAGS_MAX } from "@hype/contracts/social-limits";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { PlayerLevel } from "@/components/player/player-level";
import {
	levelSoFar,
	setReadFlair,
	watchLevel,
} from "@/components/player/player-levels";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairAvatar } from "@/components/player/read-flair-avatar";
import { PlayerMarks } from "@/components/social/player-marks";
import { PostRow } from "@/components/social/post-row";
import { AvatarFire } from "@/components/streaks/avatar-fire";
import { api } from "@/lib/api-client";
import { steamIdOfHref } from "@/lib/profile-href";

const AVATAR = `https://avatars.steamstatic.com/${"a".repeat(40)}_full.jpg`;
const PLAYER = {
	avatar: AVATAR,
	flair: { hat: "demo-hat" },
	name: "Demo Player",
	steamId: "76561198000000001",
};

const pause = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

type Element = ReactElement<Record<string, unknown>>;

/** The elements a component returns, outermost first. */
function parts(node: ReactNode): Element[] {
	if (Array.isArray(node)) {
		return node.flatMap(parts);
	}
	return isValidElement<Record<string, unknown>>(node)
		? [node, ...parts(node.props.children as ReactNode)]
		: [];
}
const part = (elements: Element[], type: unknown) =>
	elements.find((e) => e.type === type);

describe("PlayerPicture", () => {
	test("draws the picture, the silhouette, the fire and the flair", () => {
		const drawn = parts(PlayerPicture({ player: PLAYER, size: "sm" }));
		expect(part(drawn, AvatarImage)?.props.alt).toBe("");
		expect(part(drawn, ClassAvatarFallback)?.props.seed).toBe(PLAYER.name);
		expect(part(drawn, AvatarFire)?.props.steamId).toBe(PLAYER.steamId);
		expect(part(drawn, PlayerAvatar)?.props).toMatchObject({
			flair: PLAYER.flair,
			steamId: PLAYER.steamId,
		});
	});

	test("flair the row does not have is read by SteamID64 (#1604)", () => {
		const { flair: _, ...bare } = PLAYER;
		const drawn = parts(PlayerPicture({ player: bare }));
		expect(part(drawn, ReadFlairAvatar)?.props.steamId).toBe(PLAYER.steamId);
		// Known to wear nothing, or nobody to ask for: no read.
		for (const player of [{ ...PLAYER, flair: null }, { name: "Guest" }]) {
			const plain = parts(PlayerPicture({ player }));
			expect(part(plain, ReadFlairAvatar)).toBeUndefined();
			expect(part(plain, PlayerAvatar)).toBeDefined();
		}
	});

	test("takes the picture file that fits the drawn size", () => {
		const src = (className: string) =>
			part(parts(PlayerPicture({ className, player: PLAYER })), AvatarImage)
				?.props.src;
		expect(src("size-5")).not.toBe(src("size-32"));
		expect(src("size-32")).toBe(AVATAR);
	});

	test("nobody gets a hat for free, in December too (#1506)", () => {
		const drawn = parts(PlayerPicture({ player: PLAYER }));
		const inside = parts(part(drawn, Avatar)?.props.children as ReactNode);
		expect(inside.map((e) => e.type)).toEqual([
			AvatarImage,
			ClassAvatarFallback,
			AvatarFire,
		]);
	});

	test("a player without a picture or an id still has a face", () => {
		const html = renderToStaticMarkup(
			<PlayerPicture className="size-8" player={{ name: "Guest" }} title="Me" />
		);
		expect(html).toContain('data-slot="avatar"');
		expect(html).toContain("size-8");
		expect(html).toContain('title="Me"');
	});
});

describe("PlayerLevel", () => {
	afterEach(() => spyOn(api, "get").mockRestore());

	test("a level the row has is drawn at once", () => {
		const html = renderToStaticMarkup(
			<PlayerLevel level={42} rebirths={2} steamId={PLAYER.steamId} />
		);
		expect(html).toContain("42");
		expect(html).toContain("shrink-0");
	});

	test("keeps room while the level is read; nobody to read gets nothing", () => {
		expect(
			renderToStaticMarkup(<PlayerLevel steamId={PLAYER.steamId} />)
		).toContain('aria-hidden="true"');
		for (const steamId of [undefined, null, "", "BOT"]) {
			expect(renderToStaticMarkup(<PlayerLevel steamId={steamId} />)).toBe("");
		}
	});

	test("the rows of a page share one request, and a level is asked once", async () => {
		const id = (n: number) => `76561198${100_000_000 + n}`;
		const get = spyOn(api, "get").mockImplementation(((path: string) => {
			const ids = new URL(path, "https://x.test").searchParams.get("ids");
			return Promise.resolve({
				levels: Object.fromEntries(
					(ids ?? "")
						.split(",")
						.filter((steamId) => steamId !== id(0))
						.map((steamId) => [steamId, { level: 10 }])
				),
			});
		}) as typeof api.get);
		const watch = (n: number) =>
			new Promise<void>((resolve) => {
				watchLevel(id(n), resolve);
			});
		await Promise.all([watch(1), watch(0), watch(1)]);
		expect(get.mock.calls.map(([path]) => path)).toEqual([
			`/api/social/levels?ids=${id(0)},${id(1)}`,
		]);
		expect(levelSoFar(id(1))).toEqual({ level: 10 });
		// No profile: known to have none, so the row draws nothing.
		expect(levelSoFar(id(0))).toBeNull();
		// What you just put on shows without a new read (#1604).
		setReadFlair(id(1), { hat: "hat-party" });
		expect(levelSoFar(id(1))).toEqual({
			flair: { hat: "hat-party" },
			level: 10,
		});

		// A later row with the same player is answered from what was read.
		watchLevel(id(1), () => undefined);
		await pause(60);
		expect(get).toHaveBeenCalledTimes(1);

		// More players than one request takes: split, still not one per row.
		await Promise.all(
			Array.from({ length: LEVEL_TAGS_MAX + 1 }, (_, n) => watch(1000 + n))
		);
		expect(get).toHaveBeenCalledTimes(3);
	});

	test("a failed read leaves the rows without a level and is not repeated", async () => {
		const steamId = "76561198200000000";
		const get = spyOn(api, "get").mockRejectedValue(new Error("down"));
		await new Promise<void>((resolve) => {
			watchLevel(steamId, resolve);
		});
		expect(levelSoFar(steamId)).toBeNull();
		watchLevel(steamId, () => undefined);
		await pause(60);
		expect(get).toHaveBeenCalledTimes(1);
	});
});

describe("the guild tag beside a name (#766)", () => {
	const guild = {
		color: "#aa3322",
		emblem: "crown",
		name: "Demo",
		tag: "DEMO",
	};

	test("inside a list row it is no link, and `icon` keeps only the emblem", () => {
		const row = renderToStaticMarkup(
			<PlayerMarks link={false} player={{ guild }} />
		);
		expect(row).toContain("DEMO");
		expect(row).not.toContain("<a");
		expect(row).toContain('"max-sm:sr-only"');
		expect(
			renderToStaticMarkup(<PlayerMarks icon link={false} player={{ guild }} />)
		).toContain('"sr-only"');
	});

	test("a post shows it in full on phones, under the name", () => {
		const html = renderToStaticMarkup(
			<PostRow
				avatar={null}
				heading="Demo Player"
				showLevel={false}
				stacked={{ guild, level: 7, name: "Demo Player", steamId: "" }}
				when="1h"
			/>
		);
		expect(html).toContain("/guilds/DEMO");
		expect(html).toContain("DEMO</span>");
		expect(html).not.toContain("sr-only");
	});
});

test("steamIdOfHref reads the player of a profile link, and of nothing else", () => {
	expect(steamIdOfHref("/u/76561198000000001")).toBe("76561198000000001");
	for (const href of [null, undefined, "", "/u/name", "/forum/1"]) {
		expect(steamIdOfHref(href)).toBeNull();
	}
});
