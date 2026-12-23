// /profile: a player's level and the XP to the next one, playtime, guild and
// badges. Same rules as /rank about who may see whom (player-option.ts).
import type { ProfileLookup } from "../backend-game";
import type { PanelBlock } from "../cards/panel";
import type { Command, CommandContext } from "../context";
import { levelText, num, playerName } from "../text";
import { panelReply } from "./panel-reply";
import { nobodyNamed, notShown, wantedPlayer } from "./player-option";

type Found = Extract<ProfileLookup, { status: "ok" }>;

const hours = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "142.5 h", or a dash for someone who never played on the servers. */
const playtime = (h: number | null) =>
	h === null ? "None yet" : `${hours.format(h)} h`;

function blocksOf({ player, profile }: Found): PanelBlock[] {
	const { badges, badgesOwned, guild } = profile;
	const blocks: PanelBlock[] = [
		{
			figure: { label: "Level", value: levelText(player) },
			flag: player.country?.code,
			lines: [
				guild ? `[${guild.tag}] ${guild.name}` : "In no guild",
				...(profile.title ? [profile.title] : []),
			],
			name: playerName(player.name),
			picture: player.avatar,
			type: "hero",
		},
		{
			items: [
				{ label: "Rank", value: `#${num(player.rank.overall)}` },
				{ label: "XP", value: num(player.score) },
				{ label: "Playtime", value: playtime(profile.hoursPlayed) },
				{ label: "Badges", value: num(badgesOwned) },
			],
			type: "tiles",
		},
		{
			label: `Level ${num(player.level + 1)}`,
			note: `${num(profile.xpForNextLevel - profile.xpIntoLevel)} XP to go`,
			share: profile.xpIntoLevel / profile.xpForNextLevel,
			type: "progress",
			value: `${num(profile.xpIntoLevel)} / ${num(profile.xpForNextLevel)} XP`,
		},
	];
	if (badges.length) {
		blocks.push({
			head: "Newest badges",
			rows: badges.map((b) => ({ picture: b.image, text: b.name })),
			type: "rows",
		});
	}
	return blocks;
}

export const profileCommand =
	(ctx: CommandContext): Command =>
	async (i) => {
		const wanted = wantedPlayer(i);
		if (!wanted) {
			return nobodyNamed();
		}
		const found = await ctx.backend.profile(wanted);
		if (found.status !== "ok") {
			return notShown(ctx, wanted, "profile");
		}
		const { player, profile } = found;
		return panelReply(ctx, {
			blocks: blocksOf(found),
			buttons: [
				["View profile", `/u/${player.steamId}?from=discord`],
				...(profile.guild
					? [["Guild", `/guilds/${profile.guild.tag}`] as [string, string]]
					: []),
			],
			name: "profile",
			// The owner of a private profile sees it, and nobody else.
			private: player.private,
			title: "Profile",
		});
	};
