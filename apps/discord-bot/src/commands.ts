// Slash commands: leaderboards, a player's rank, and the Discord to Steam link.
//
// Discord POSTs each interaction to the bot (server.ts), which verifies the
// signature and calls handleInteraction() here. Every command works in a
// server, in a DM with the bot and, when a user installed the app, in any DM
// or group DM (definitions.ts): the caller is `member.user` in a server and
// `user` everywhere else. Commands that show something answer with an image
// card (cards/), the account commands with text. The commands that read the
// game (/season and so on) are one file each in game/. Linking itself stays
// on the website (Settings > Connections, Discord OAuth), so a link always proves
// both the Steam sign-in and the Discord account. The bot only reads that
// link through the backend, and can remove the caller's own link or change
// the caller's own sharing setting.
//
// Privacy: /rank user and /profile user show another user only after that user
// turned sharing on (/sharing, off by default). Not linked, sharing off and a
// private profile all get the same reply (game/player-option.ts), so the reply
// says nothing about the user. With user install both also work in DMs, so
// sharing means "anyone who uses them on you", and the wording says so. The
// global chat channel is different: a linked member shows there as their titan
// player until they turn that off (titantf/titan#2003, chat-bridge.ts).
//
// Every reply sets allowed_mentions to none and escapes player names, so a
// name can never ping @everyone or carry a masked link.
import { BackendError, type LeaderboardRow, type Sharing } from "./backend";
import type { PlayerCard } from "./backend-player";
import { type Command, type CommandDeps, commandContext } from "./context";
import {
	BOARD_TITLES,
	BOARDS,
	type Board,
	SHARING_STATES,
	type SharingState,
} from "./definitions";
import { challengeCommand } from "./game/challenge";
import { contractsCommand } from "./game/contracts";
import { eventsCommand } from "./game/events";
import { guildCommand } from "./game/guild";
import { helpCommand } from "./game/help";
import { inventoryCommand, walletCommand } from "./game/inventory";
import { inviteAnswer } from "./game/invite-answer";
import { itemCommand } from "./game/item";
import { nobodyNamed, notShown, wantedPlayer } from "./game/player-option";
import { profileCommand } from "./game/profile";
import { seasonCommand } from "./game/season";
import { serversCommand } from "./game/servers";
import {
	escapeName,
	flag,
	type Interaction,
	type InteractionHandler,
	type InteractionResponse,
	InteractionType,
	invoker,
	linkButton,
	notice,
	option,
	ResponseType,
	reply,
} from "./interaction";
import { levelText, num } from "./text";
import { ticketCommand } from "./tickets/handler";

export function leaderboardLine(board: Board, r: LeaderboardRow): string {
	const name = escapeName(r.name);
	if (board === "countries") {
		return `**${r.rank}.** ${flag(r.countryCode)}${name} · ${num(r.score)} XP · ${num(r.players)} ${r.players === 1 ? "player" : "players"}`;
	}
	if (board === "dodgeball") {
		return `**${r.rank}.** ${name} · ${num(r.skillRating)} SR · ${num(r.topSpeed)} mph`;
	}
	return `**${r.rank}.** ${flag(r.countryCode)}${name} · Lv ${levelText(r)} · ${num(r.score)} XP · ${(r.kdr ?? 0).toFixed(2)} KDR`;
}

/* --------------------------------- commands -------------------------------- */

const TOP = 10;

export function createCommands(deps: CommandDeps): InteractionHandler {
	const context = commandContext(deps);
	const { backend, color, howToLink, notLinked, settingsUrl, site } = context;
	const { siteHost, siteName } = context;

	async function leaderboard(i: Interaction): Promise<InteractionResponse> {
		const raw = option(i, "board");
		const board: Board = BOARDS.includes(raw as Board)
			? (raw as Board)
			: "overall";
		const rows = (await backend.leaderboard(board)).slice(0, TOP);
		const path =
			board === "overall" ? "/leaderboards/career" : `/leaderboards/${board}`;
		const response = reply({
			components: [linkButton("Full leaderboard", site(path))],
			embeds: [
				{
					color,
					description: rows.length
						? rows.map((r) => leaderboardLine(board, r)).join("\n")
						: "No players yet.",
					title: `${siteName} · ${BOARD_TITLES[board]}`,
					url: site(path),
				},
			],
		});
		// An empty board has nothing to draw: the embed says so.
		return rows.length
			? {
					...response,
					card: { board, kind: "leaderboard", rows, site: siteHost },
				}
			: response;
	}

	function rankEmbed(p: PlayerCard, ephemeral = false): InteractionResponse {
		const profileUrl = site(`/u/${p.steamId}?from=discord`);
		const fields = [
			{
				inline: true,
				name: "Rank",
				value: `#${num(p.rank.overall)} of ${num(p.rank.total)}`,
			},
			...(p.country && p.rank.country !== null
				? [
						{
							inline: true,
							name: "Country rank",
							value: `${flag(p.country.code)}#${num(p.rank.country)} in ${escapeName(p.country.name)}`,
						},
					]
				: []),
			{ inline: true, name: "Level", value: levelText(p) },
			{ inline: true, name: "XP", value: num(p.score) },
			{ inline: true, name: "Kills", value: num(p.kills) },
			{ inline: true, name: "KDR", value: p.kdr.toFixed(2) },
		];
		const avatar = p.avatar?.startsWith("https://") ? p.avatar : undefined;
		const response = reply(
			{
				components: [linkButton("View profile", profileUrl)],
				embeds: [
					{
						color,
						fields,
						...(avatar ? { thumbnail: { url: avatar } } : {}),
						title: escapeName(p.name),
						url: profileUrl,
					},
				],
			},
			ephemeral
		);
		return { ...response, card: { kind: "rank", player: p, site: siteHost } };
	}

	async function rank(i: Interaction): Promise<InteractionResponse> {
		const wanted = wantedPlayer(i);
		if (!wanted) {
			return nobodyNamed();
		}
		const found =
			"query" in wanted
				? await backend.player(wanted.query)
				: await backend.linked(wanted.discordId, wanted.self);
		// The owner of a private profile still sees their own numbers, privately.
		return found.status === "ok"
			? rankEmbed(found.player, found.player.private)
			: notShown(context, wanted, "rank");
	}

	async function link(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		const found = await backend.linked(me.id, true);
		if (found.status === "ok") {
			const p = found.player;
			return reply(
				{
					components: [
						linkButton("View profile", site(`/u/${p.steamId}?from=discord`)),
					],
					content: `Your Discord is linked to **${escapeName(p.name)}** (SteamID ${p.steamId}). Others can see it with /rank user and /profile user only if you turn sharing on with /sharing. What you write in our chat channel shows as your Titan player, unless your profile is private or you turn that off on the website in Settings, Connections. Use /unlink to remove the link.`,
				},
				true
			);
		}
		return reply(
			{
				components: [linkButton("Link my accounts", settingsUrl)],
				content: `To link your Discord to your Steam account: ${howToLink} Discord asks you to approve, and the link is done. Link Discord to get the Titan+ role. Nobody can look you up by your Discord name until you turn sharing on with /sharing. What you write in our chat channel then shows as your Titan player, unless your profile is private or you turn that off.`,
			},
			true
		);
	}

	async function unlink(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		// Only ever the caller's own id, taken from the signed interaction.
		let removed: boolean;
		try {
			removed = await backend.unlink(me.id);
		} catch (error) {
			if (error instanceof BackendError && error.status === 403) {
				return notice(
					`Your Titan account is banned, so its links cannot be changed. You can see the ban and appeal it at ${site("/banned")}.`
				);
			}
			throw error;
		}
		return notice(
			removed
				? "Done. Your Discord is no longer linked to your Steam account. Use /link to link it again."
				: "Your Discord is not linked to any Steam account."
		);
	}

	const chatNote = (shared: boolean): string =>
		shared
			? "What you write in our chat channel shows as your Titan player, unless your profile is private."
			: "What you write in our chat channel shows with your Discord name and username.";

	/** `chosen`: the member set it just now, so chat follows it too. */
	const sharingNotice = (
		state: Sharing,
		chosen: boolean
	): InteractionResponse => {
		if (!state.linked) {
			return notLinked(
				"Your Discord is not linked to a Steam account, so there is nothing to share."
			);
		}
		const chat = chosen
			? chatNote(state.shared)
			: "Who you are in our chat channel is set on the website in Settings, Connections.";
		return notice(
			state.shared
				? `Sharing is on. Anyone who uses /rank user or /profile user on you, in a server or a DM, sees your Steam name, SteamID, stats, guild and badges. A private profile stays hidden. ${chat} Turn it off with /sharing state:Off.`
				: `Sharing is off. Nobody can look you up with /rank user or /profile user. ${chat} Turn it on with /sharing state:On.`
		);
	};

	async function sharing(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		const raw = option(i, "state");
		if (raw === undefined) {
			return sharingNotice(await backend.sharing(me.id), false);
		}
		if (!SHARING_STATES.includes(raw as SharingState)) {
			return notice("Choose On or Off.");
		}
		// Only ever the caller's own id, taken from the signed interaction.
		return sharingNotice(await backend.setSharing(me.id, raw === "on"), true);
	}

	const inviteButton = inviteAnswer(context);
	const handlers: Record<string, Command> = {
		bug: ticketCommand(context, "bug"),
		challenge: challengeCommand(context),
		contracts: contractsCommand(context),
		events: eventsCommand(context),
		guild: guildCommand(context),
		help: helpCommand(context),
		inventory: inventoryCommand(context),
		item: itemCommand(context, "item"),
		leaderboard,
		link,
		market: itemCommand(context, "market"),
		profile: profileCommand(context),
		rank,
		season: seasonCommand(context),
		servers: serversCommand(context),
		sharing,
		ticket: ticketCommand(context, "ticket"),
		unlink,
		wallet: walletCommand(context),
	};

	/** Answer one verified interaction. Never throws: failures become a private notice. */
	return async (i, onError) => {
		if (i.type === InteractionType.Ping) {
			return { type: ResponseType.Pong };
		}
		if (i.type === InteractionType.MessageComponent) {
			return await inviteButton(i, onError);
		}
		if (i.type !== InteractionType.Command || !i.data) {
			return notice("This action is not supported.");
		}
		const handler = Object.hasOwn(handlers, i.data.name)
			? handlers[i.data.name]
			: undefined;
		if (!handler) {
			return notice("Unknown command.");
		}
		try {
			return await handler(i);
		} catch (err) {
			onError?.(err, i.data.name);
			return notice("Something went wrong. Try again in a minute.");
		}
	};
}
