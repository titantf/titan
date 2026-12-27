// /servers: the game servers that are up, with map, players and join buttons.
// A join button opens a page of the website that hands over to Steam
// (steam://connect), because Discord buttons take web links only.
import type { ServersView } from "../backend-game";
import type { Command, CommandContext } from "../context";
import { linkButton, reply } from "../interaction";
import { cutText, num } from "../text";
import { panelReply } from "./panel-reply";

const SHOWN = 8;
/** Discord allows five buttons in a row; one is the server list. */
const JOIN_BUTTONS = 4;
const LABEL_MAX = 34;

type Server = ServersView["servers"][number];

const players = (s: Server) => `${num(s.players)} / ${num(s.slots)}`;

/** "VA · x1000": where the machine runs, next to its flag. */
const nameOf = (s: Server) => (s.place ? `${s.place} · ${s.name}` : s.name);

const joinLabel = (name: string) => {
	const label = `Join ${name}`;
	return label.length > LABEL_MAX
		? `${cutText(label, LABEL_MAX - 1).trimEnd()}…`
		: label;
};

export const serversCommand =
	(ctx: CommandContext): Command =>
	async () => {
		const { online, servers, statusKnown } = await ctx.backend.servers();
		if (!servers.length) {
			return reply({
				components: [linkButton("Servers", ctx.site("/servers"))],
				content: statusKnown
					? "No server is up right now."
					: "The server list is not available right now. Try again in a minute.",
			});
		}
		const shown = servers.slice(0, SHOWN);
		return panelReply(ctx, {
			blocks: [
				{
					rows: shown.map((s) => ({
						flag: s.countryCode,
						note: s.map,
						text: nameOf(s),
						values: [players(s)],
					})),
					type: "rows",
				},
			],
			buttons: [
				["All servers", "/servers"],
				...shown
					.slice(0, JOIN_BUTTONS)
					.map((s): [string, string] => [
						joinLabel(s.name),
						`/api/servers/${s.id}/connect`,
					]),
			],
			name: "servers",
			right: online === 1 ? "1 player online" : `${num(online)} players online`,
			title: "Servers",
		});
	};
