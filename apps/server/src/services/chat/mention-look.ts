// How the players a game chat line names look in game (titantf/titan#1568):
// the name they play with, in the colours, tags and icons of their loadout, as
// titan-chat draws it on their own server (Format_Name). Read here because
// their server is often another one than the server that shows the line.
// sender-look.ts draws the sender of a website line with it (#1723).
import { hexOf } from "@hype/contracts/chat-prefix-look";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { parseNameDye } from "@hype/contracts/name-tags";
import { ProfileModel } from "@hype/db";
import {
	cutText,
	type LoadoutSection,
	PLUS_TAG_MAX,
} from "@hype/game-contract";

import { logEvent } from "../../lib/request-log";
import { hasPlus } from "../core/badges";
import { isPlusActive, loadUserCards, type UserCard } from "../core/user-cards";
import { contributorLevelOf, gameRoleBadges } from "../game/core/chat-icons";
import type { GameProfile } from "../game/core/types";
import { loadLoadoutSection } from "../game/items/loadout-section";
import { messageLine } from "../game/players-chat/private-messages/text";
import { stripGameMarkup } from "../game/players-chat/util";
import { NO_GAME_ADMIN_BADGE } from "../titles/game-tag";
import { drawMentions, type MentionLook } from "./mention-draw";
import { livePlayers, withoutAfkTag } from "./mention-people";
import type { StoredMention } from "./mentions";

/** Team colours of a name without a Name Dye (titan-chat C_TEAM_RED, C_TEAM_BLU). */
const TEAM_COLORS: Readonly<Record<number, string>> = {
	2: "B8383B",
	3: "5885A2",
};
const WHITE = "FFFFFF";
const COLOUR_PREFIX_RE = /^(?:#|0x)/iu;

/** A stored colour; old ones may miss leading zeros. */
export const savedColour = (
	value: string | null | undefined
): string | null => {
	const hex = (value ?? "").trim().replace(COLOUR_PREFIX_RE, "");
	return hex ? hexOf(hex.padStart(6, "0")) : null;
};

/** The Titan+ title and title colour of one team; empty without either. */
function teamTitleOf(profile: GameProfile, team: number, plus: boolean) {
	if (plus && team === 2) {
		return { color: profile.customTitleRedColor, text: profile.customTitleRed };
	}
	if (plus && team === 3) {
		return { color: profile.customTitleBluColor, text: profile.customTitleBlu };
	}
	return { color: "", text: "" };
}

/** Their Titan+ title as titan-chat picks it: the team's, else the shared one (#369). */
function titleOf(
	profile: GameProfile | undefined,
	team: number,
	plus: boolean
) {
	if (!profile) {
		return null;
	}
	const own = teamTitleOf(profile, team, plus);
	const text =
		stripGameMarkup(own.text ?? "", PLUS_TAG_MAX) ||
		stripGameMarkup(profile.customTitle ?? "", PLUS_TAG_MAX);
	return text
		? {
				color: savedColour(own.color || profile.customTitleColor) ?? WHITE,
				text,
			}
		: null;
}

/** A name as chat may print it: no idle tag or control bytes, "{TF}" as "(TF)". */
export const chatName = (name: string | null | undefined): string =>
	withoutAfkTag(cutText(messageLine(plainPlayerName(name)), 64));

/** A player's look, with what it was read from. */
export interface PlayerLook {
	card: UserCard;
	/** Shows a Contributor badge. */
	contributor: boolean;
	look: MentionLook;
	profile: GameProfile | null;
	/** What they wear, by loadout slot. */
	slots: LoadoutSection["slots"];
	/** The name wears the staff star. */
	staffIcon: boolean;
}

/** The looks by SteamID64; a player without a profile has none. */
export async function mentionLooks(
	steamIds: readonly string[]
): Promise<Map<string, MentionLook>> {
	const players = await playerLooks(steamIds);
	return new Map([...players].map(([id, player]) => [id, player.look]));
}

/** The same, with what the looks were read from. */
export async function playerLooks(
	steamIds: readonly string[]
): Promise<Map<string, PlayerLook>> {
	const ids = [...new Set(steamIds)];
	const looks = new Map<string, PlayerLook>();
	if (ids.length === 0) {
		return looks;
	}
	const [cards, live, profiles] = await Promise.all([
		loadUserCards(ids, { by: "steamId" }),
		livePlayers(),
		ProfileModel.find({ steamId: { $in: ids } }).lean<GameProfile[]>(),
	]);
	const profileOf = new Map(profiles.map((p) => [p.steamId, p]));
	await Promise.all(
		ids.map(async (steamId) => {
			const card = cards.get(steamId);
			const profile = profileOf.get(steamId);
			const player = live.get(steamId);
			const name = chatName(player?.name) || chatName(card?.name);
			if (!(card && name)) {
				return;
			}
			const userId = profile?.userId ?? null;
			const [loadout, contributorLevel] = await Promise.all([
				loadLoadoutSection({ profile: profile ?? null, userId }),
				userId ? contributorLevelOf(userId) : 0,
			]);
			const { chatIcons } = gameRoleBadges({
				adminBadge: NO_GAME_ADMIN_BADGE,
				choices: profile?.settings,
				contributorLevel,
				plus: isPlusActive(card.plusUntil),
				role: card.roleRaw,
			});
			const team = player?.team ?? 0;
			const plus = hasPlus(card.plusUntil, card.roleRaw, {
				staffImpliesPlus: true,
			});
			const dye = parseNameDye(loadout.slots.namedye?.function);
			const ownColor = team === 3 ? dye?.blu : dye?.red;
			looks.set(steamId, {
				card,
				contributor: contributorLevel > 0,
				look: {
					birthday: card.birthday,
					color: ownColor ?? TEAM_COLORS[team] ?? WHITE,
					icons: [
						...chatIcons.staff,
						...chatIcons.plus,
						...chatIcons.contributor,
					],
					name,
					tags: card.tags,
					title: titleOf(profile, team, plus),
				},
				profile: profile ?? null,
				slots: loadout.slots,
				staffIcon: chatIcons.staff.length > 0,
			});
		})
	);
	return looks;
}

/**
 * `styled` with its mentions drawn as names (drawMentions). A failed read
 * leaves the line as it was typed: the line matters more than its names.
 */
export async function drawLine(line: {
	/** Bytes the game puts in front of the line. */
	before?: number;
	mentions: readonly StoredMention[];
	message: string;
	styled: string;
}): Promise<string> {
	const { before, mentions, message, styled } = line;
	if (mentions.length === 0) {
		return styled;
	}
	try {
		const looks = await mentionLooks(mentions.map((m) => m.steamId));
		return drawMentions(
			styled,
			message,
			mentions.flatMap(({ length, start, steamId }) => {
				const look = looks.get(steamId);
				return look ? [{ length, look, start }] : [];
			}),
			before
		);
	} catch (error) {
		logEvent("warn", { action: "chat.mention_look_failed" }, error);
		return styled;
	}
}
