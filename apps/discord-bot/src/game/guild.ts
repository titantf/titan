// /guild: a guild's public summary by its tag, the same as its page on the
// website: members, XP, last week's guild contracts and the top members.
// With accept:True the asker takes that guild's invite instead (private).
import type { GuildInviteAnswer, GuildView } from "../backend-world";
import type { PanelBlock } from "../cards/panel";
import type { Command, CommandContext } from "../context";
import {
	escapeText,
	type InteractionResponse,
	invoker,
	linkButton,
	notice,
	option,
	reply,
} from "../interaction";
import { cleanText, cutText, levelText, num, playerName } from "../text";
import { panelReply } from "./panel-reply";

type Found = Extract<GuildView, { status: "ok" }>;

const TAG_MAX = 8;
const ABOUT_MAX = 90;
const hours = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** A rank as the website names it (Guildmaster for owner, #1298); the stored word otherwise. */
function rankName(labels: Found["rankLabels"], rank: string): string {
	return labels?.[rank] ?? rank.charAt(0).toUpperCase() + rank.slice(1);
}

function lastWeek(week: Found["lastWeek"]): string {
	if (!week) {
		return "No score";
	}
	return week.place === null
		? `${num(week.score)} points`
		: `#${num(week.place)} of ${num(week.of)}`;
}

function blocksOf({
	guild,
	lastWeek: week,
	rankLabels,
	top,
}: Found): PanelBlock[] {
	const about = cleanText(guild.description, ABOUT_MAX);
	const blocks: PanelBlock[] = [
		{
			figure: {
				label: "Season place",
				value: guild.position === null ? "None" : `#${num(guild.position)}`,
			},
			lines: [
				`[${guild.tag}]${guild.owner ? ` · ${rankName(rankLabels, "owner")} ${playerName(guild.owner)}` : ""}`,
				...(about ? [about] : []),
			],
			name: guild.name,
			picture: null,
			type: "hero",
		},
		{
			items: [
				{
					label: "Members",
					value: `${num(guild.memberCount)} / ${num(guild.memberCap)}`,
				},
				{ currency: "xp", label: "XP", value: num(guild.score) },
				{ label: "Playtime", value: `${hours.format(guild.playtimeHours)} h` },
				{ label: "Last week", value: lastWeek(week) },
			],
			type: "tiles",
		},
	];
	if (top.length) {
		blocks.push({
			head: "Top members",
			rows: top.map((m, n) => ({
				currency: "xp",
				note: `${rankName(rankLabels, m.rank)} · Level ${levelText(m)}`,
				rank: n + 1,
				text: playerName(m.name),
				values: [num(m.xp)],
			})),
			type: "rows",
		});
	}
	return blocks;
}

const noGuild = (tag: string) =>
	`No guild has the tag "${escapeText(tag)}". The guild list is on the website.`;

const REFUSED: Record<
	Exclude<
		GuildInviteAnswer["status"],
		"joined" | "not_found" | "not_linked" | "refused"
	>,
	string
> = {
	banned: "A banned account cannot join a guild.",
	no_invite:
		"That guild has no open invite for you. An Officer can send one, or you can ask to join on its page.",
};

function inviteReply(
	ctx: CommandContext,
	tag: string,
	answer: GuildInviteAnswer
): InteractionResponse {
	switch (answer.status) {
		case "joined":
			return reply(
				{
					components: [
						linkButton(
							"Guild page",
							ctx.site(`/guilds/${encodeURIComponent(answer.tag)}`)
						),
					],
					content: `You are now a member of **${escapeText(answer.name)}** (${escapeText(answer.tag)}).`,
				},
				true
			);
		case "not_linked":
			return ctx.notLinked(
				"Invites go to your account on the site, and your Discord is not linked to one yet."
			);
		case "refused":
			return notice(escapeText(answer.message));
		case "not_found":
			return notice(noGuild(tag));
		default:
			return notice(REFUSED[answer.status]);
	}
}

export const guildCommand =
	(ctx: CommandContext): Command =>
	async (i) => {
		const raw = option(i, "tag");
		const tag = typeof raw === "string" ? cutText(raw.trim(), TAG_MAX) : "";
		if (!tag) {
			return notice("Tell me which guild: give its tag, like TTN.");
		}
		if (option(i, "accept") === true) {
			const me = invoker(i);
			// Only ever the caller's own id, taken from the signed interaction.
			return me
				? inviteReply(ctx, tag, await ctx.backend.acceptGuildInvite(me.id, tag))
				: notice("Could not read your Discord account.");
		}
		const found = await ctx.backend.guild(tag);
		if (found.status !== "ok") {
			return notice(noGuild(tag));
		}
		const path = `/guilds/${encodeURIComponent(found.guild.tag)}`;
		return panelReply(ctx, {
			blocks: blocksOf(found),
			buttons: [["Guild page", path]],
			name: "guild",
			right: `[${found.guild.tag}]`,
			title: "Guild",
		});
	};
