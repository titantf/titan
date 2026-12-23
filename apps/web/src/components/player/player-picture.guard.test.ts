/// <reference types="bun" />

/**
 * Every player on the site is drawn with PlayerPicture
 * (packages/site/src/components/player/player-picture.tsx), so a picture never
 * misses the hat, the fire or the flair again (#432), and a page that uses it
 * shows the career level too. A picture is given the flair or the SteamID64 it
 * is read by, so the same player looks the same everywhere, the launcher
 * included (#1604). If this fails: use PlayerPicture with PlayerLevel beside
 * the name. A new entry in a list below needs a reason like the others.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../../..");
const SOURCES = ["apps/desktop/src", "apps/web/src", "packages/site/src"];
const TEST_FILE = /\.test\.tsx$/;
const COMMENTS = /\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g;

/** The pieces of a picture, and a plain image of somebody's avatar. */
const OWN_PICTURE =
	/<Avatar(?:Image|Fire)\b|<(?:img|Image)\b[^<]*?\bsrc=\{[^}]*avatar/i;
const PICTURE = /<PlayerPicture\b/;
const LEVEL = /<(?:PlayerLevels?|AuthorLevel|CareerLevelChip|LevelPill)\b/;

/** `player={{ ... }}` written out on the spot, with what is in it. */
const PLAYER_LITERAL =
	/<PlayerPicture\b(?:(?!\/>)[\s\S])*?\bplayer=\{\{([^{}]*)\}\}/g;
/** The flair, the id it is read by, or a whole player spread in. */
const WEARS = /\b(?:flair|steamId)\b|\.\.\./;
const drawsBare = (text: string) =>
	[...text.matchAll(PLAYER_LITERAL)].some(
		([, player]) => !WEARS.test(player ?? "")
	);

const NO_FLAIR_ALLOWED: Record<string, string> = {
	"apps/web/src/components/flair/avatar-picker.tsx":
		"your Steam picture alone, to choose between it and the Titan 3D one",
	"apps/web/src/components/flair/avatar-slot.tsx":
		"the Loadout's Avatar slot: only the picture, the hat and frame have slots of their own",
};

const OWN_PICTURE_ALLOWED: Record<string, string> = {
	"apps/web/src/components/admin/kit/person.tsx": "staff tool",
	"apps/web/src/components/admin/search/admin-search-palette.tsx": "staff tool",
	"apps/web/src/components/admin/shared.tsx": "staff tool",
	"apps/web/src/components/admin/user-detail.tsx": "staff tool",
	"apps/web/src/components/coinflip/jackpot-draw.tsx":
		"the spinning strip: square pictures, the winner's burn when it stops",
	"apps/web/src/components/commerce/admin-orders.tsx": "staff tool",
	"apps/web/src/components/flair/flair-preview.tsx":
		"staff preview of flair on a made-up player",
	"apps/web/src/components/moderation/moderation-bits.tsx": "staff tool",
	"apps/web/src/components/staff-profile/staff-actions.tsx":
		"staff tool: who each action in a staff member's Staff view was on",
	"apps/web/src/lib/og/detail-art.tsx":
		"the detail share card image: satori draws a plain <img>, not components",
	"apps/web/src/lib/og/detail-card.tsx":
		"the detail share card image: satori draws a plain <img>, not components",
	"apps/web/src/lib/og/thread-card.tsx":
		"the thread share card image: satori draws a plain <img>, not components",
	"packages/site/src/components/player/player-picture.tsx": "the one picture",
};

const NO_LEVEL_ALLOWED: Record<string, string> = {
	"apps/desktop/src/components/chat-author.tsx":
		"the launcher's one picture; its rows put their own LevelChip by the name",
	"apps/web/src/components/challenges/past-weeks.tsx":
		"a past week's top players: a row of small faces with no names beside them",
	"apps/web/src/components/events/event-co-hosts-field.tsx":
		"the host's name beside it (HostName) already shows the level",
	"apps/web/src/components/events/event-people.tsx":
		"the event's Going faces: a stack of faces with no names beside them",
	"apps/web/src/components/flair/avatar-picker.tsx":
		"your own Steam picture while you pick your avatar, with no name beside it",
	"apps/web/src/components/flair/avatar-slot.tsx":
		"the Loadout's Avatar slot tile: your own picture, with no name beside it",
	"apps/web/src/components/guilds-hq/parts.tsx":
		"only the face; the rows that use it put the level beside the name",
	"apps/web/src/components/servers/play/live-now.tsx":
		"three tiny faces of the goal's top helpers, decorative, no names",
	"apps/web/src/components/servers/player-faces.tsx":
		"a stack of tiny faces: the level is in each face's title",
	"packages/site/src/components/social/author-marks.tsx":
		"the tiny face on a like: the author's level is in the same post",
};

const files = SOURCES.flatMap((source) =>
	readdirSync(join(ROOT, source), { encoding: "utf8", recursive: true })
		.filter((name) => name.endsWith(".tsx") && !TEST_FILE.test(name))
		.map((name) => {
			const path = join(ROOT, source, name);
			return {
				name: relative(ROOT, path).replaceAll("\\", "/"),
				text: readFileSync(path, "utf8").replace(COMMENTS, "$1"),
			};
		})
);
const matching = (matches: (text: string) => boolean) =>
	files
		.filter(({ text }) => matches(text))
		.map(({ name }) => name)
		.sort();

describe("player pictures", () => {
	test("the patterns see a picture drawn by hand", () => {
		for (const text of [
			'<Avatar><AvatarImage alt="" src={src} /></Avatar>',
			"<AvatarFire steamId={steamId} />",
			'<img alt="" height={32} src={r.avatarUrl} width={32} />',
			'<Image\n\talt=""\n\tsrc={smallAvatar(player.avatar)}\n/>',
		]) {
			expect(text).toMatch(OWN_PICTURE);
		}
		expect('<img alt="" src={item.icon} />').not.toMatch(OWN_PICTURE);
		expect("<PlayerPicture player={player} />").not.toMatch(OWN_PICTURE);
	});

	test("are drawn with PlayerPicture", () => {
		// Equal, not a subset: an entry that is not needed any more goes away.
		expect(matching((text) => OWN_PICTURE.test(text))).toEqual(
			Object.keys(OWN_PICTURE_ALLOWED).sort()
		);
	});

	test("are given the flair, or the SteamID64 it is read by", () => {
		for (const player of [
			"{ avatar, name, steamId }",
			"{ ...user, avatar }",
			"{ avatar, flair: null, name }",
		]) {
			expect(drawsBare(`<PlayerPicture player={${player}} />`)).toBe(false);
		}
		expect(
			drawsBare(
				'<PlayerPicture\n\tclassName="size-7"\n\tplayer={{ avatar, name }}\n/>'
			)
		).toBe(true);
		expect(matching(drawsBare)).toEqual(Object.keys(NO_FLAIR_ALLOWED).sort());
	});

	test("come with the career level", () => {
		expect(matching((text) => PICTURE.test(text) && !LEVEL.test(text))).toEqual(
			Object.keys(NO_LEVEL_ALLOWED).sort()
		);
	});
});
