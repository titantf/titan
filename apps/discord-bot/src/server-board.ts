// The live server list in the community server: one message in a channel
// (#servers) that the presence service keeps current, with each game server
// that is up, its map and players, and join buttons. It replaces the old
// third-party server monitor bot (titantf/titan#801).
//
//   DISCORD_SERVER_BOARD_CHANNEL   the channel's id; off when unset. The bot
//                                  needs View Channel, Send Messages, Embed
//                                  Links and Read Message History there.
//
// It reads GET /api/discord/bot/servers with BACKEND_URL and BOT_API_TOKEN_FILE,
// like the staff answers (dm-relay.ts). After a restart it finds its message
// again among the bot's own recent messages by the title, so it never posts a
// second list. Nobody is pinged, and no token or id is ever logged.
import type { RelayConfig } from "./dm-relay";
import { cleanText, countryCode, cutText, num } from "./text";

const DISCORD_API = "https://discord.com/api/v10";
const TIMEOUT_MS = 10_000;
const SNOWFLAKE = /^\d{15,22}$/;
/** How often the list is read; the message changes only when the list did. */
export const BOARD_POLL_MS = 60_000;
/** An unchanged list is still saved this often, so "updated" stays recent. */
export const BOARD_REFRESH_MS = 10 * 60_000;
export const BOARD_TITLE = "titan.tf servers";
/** Titan blue, the colour of every titan.tf post in Discord. */
const BRAND_COLOR = 0x4b_de_ff;
/** Discord allows 25 fields; ten keep the message short on a phone. */
const SHOWN = 10;
/** Five buttons fit in a row; one is the full server list. */
const JOIN_BUTTONS = 4;
const LABEL_MAX = 34;
const NAME_MAX = 100;
const MARKDOWN_RE = /[\\*_~`|>#[\]()<@:-]/g;
const NOT_FOUND = 404;
/** Own messages read back to find the list after a restart. */
const LOOKBACK = 50;
const TRAILING_SLASHES = /\/+$/;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface BoardServer {
	bots: number;
	countryCode: string | null;
	id: string;
	map: string;
	name: string;
	players: number;
	slots: number;
}

export interface BoardView {
	online: number;
	servers: BoardServer[];
	statusKnown: boolean;
}

/** The channel's id, null when the board is off, or why it cannot run. */
export function boardConfig(
	env: Record<string, string | undefined>
): { channelId: string | null } | { problem: string } {
	const channelId = env.DISCORD_SERVER_BOARD_CHANNEL?.trim() ?? "";
	if (!channelId) {
		return { channelId: null };
	}
	return SNOWFLAKE.test(channelId)
		? { channelId }
		: { problem: "DISCORD_SERVER_BOARD_CHANNEL must be the channel's id." };
}

const text = (value: string, max = NAME_MAX) =>
	cleanText(value, max).replace(MARKDOWN_RE, (ch) => `\\${ch}`);

const flag = (code: string | null) => {
	const cc = countryCode(code);
	return cc ? `:flag_${cc}: ` : "";
};

const joinLabel = (name: string) => {
	const label = `Join ${cleanText(name, NAME_MAX)}`;
	return label.length > LABEL_MAX
		? `${cutText(label, LABEL_MAX - 1).trimEnd()}…`
		: label;
};

const playersLine = (s: BoardServer) =>
	[
		text(s.map),
		`${num(s.players)} / ${num(s.slots)} players`,
		...(s.bots ? [`${num(s.bots)} bots`] : []),
	].join(" · ");

function summary(view: BoardView, shown: number): string {
	if (!view.statusKnown) {
		return "The server check cannot reach the servers right now. The list comes back by itself.";
	}
	if (!view.servers.length) {
		return "No server is up right now.";
	}
	const people = view.online === 1 ? "1 player" : `${num(view.online)} players`;
	const more = view.servers.length - shown;
	return `**${people}** online${more > 0 ? ` · ${more} more ${more === 1 ? "server" : "servers"} on the site` : ""}`;
}

/** The message for a list: one card and a row of link buttons. */
export function boardMessage(
	view: BoardView,
	site: string,
	now: Date
): Record<string, unknown> {
	const shown = view.statusKnown ? view.servers.slice(0, SHOWN) : [];
	const buttons = [
		{ label: "All servers", url: `${site}/servers` },
		...shown.slice(0, JOIN_BUTTONS).map((s) => ({
			label: joinLabel(s.name),
			url: `${site}/api/servers/${encodeURIComponent(s.id)}/connect`,
		})),
	];
	return {
		allowed_mentions: { parse: [] },
		components: [
			{
				components: buttons.map((b) => ({ ...b, style: 5, type: 2 })),
				type: 1,
			},
		],
		content: "",
		embeds: [
			{
				color: BRAND_COLOR,
				description: summary(view, shown.length),
				fields: shown.map((s) => ({
					inline: false,
					name: `${flag(s.countryCode)}${text(s.name)}`,
					value: playersLine(s),
				})),
				footer: {
					icon_url: `${site}/apple-icon.png`,
					text: "titan.tf · updates every minute",
				},
				timestamp: now.toISOString(),
				title: BOARD_TITLE,
				url: `${site}/servers`,
			},
		],
	};
}

/** What decides whether the message must change: everything but the time. */
export const boardKey = (view: BoardView) =>
	JSON.stringify([
		view.statusKnown,
		view.online,
		view.servers
			.slice(0, SHOWN)
			.map((s) => [s.id, s.name, s.map, s.players, s.slots, s.bots]),
	]);

const isNumber = (v: unknown): v is number =>
	typeof v === "number" && Number.isFinite(v);

/** One server row as it arrives, before the check. */
type ServerRow = Partial<Record<keyof BoardServer, unknown>> | null;

/** The backend's answer, checked by hand: the presence image has no zod. */
export function parseView(value: unknown): BoardView | null {
	const v = value as Partial<Record<keyof BoardView, unknown>> | null;
	if (
		!(
			v &&
			isNumber(v.online) &&
			typeof v.statusKnown === "boolean" &&
			Array.isArray(v.servers)
		)
	) {
		return null;
	}
	const servers: BoardServer[] = [];
	for (const row of v.servers as ServerRow[]) {
		if (
			!(
				row &&
				typeof row.id === "string" &&
				typeof row.name === "string" &&
				typeof row.map === "string" &&
				isNumber(row.players) &&
				isNumber(row.slots) &&
				isNumber(row.bots)
			)
		) {
			return null;
		}
		servers.push({
			bots: row.bots,
			countryCode: typeof row.countryCode === "string" ? row.countryCode : null,
			id: row.id,
			map: row.map,
			name: row.name,
			players: row.players,
			slots: row.slots,
		});
	}
	return { online: v.online, servers, statusKnown: v.statusKnown };
}

export interface ServerBoardDeps {
	backend: RelayConfig;
	botToken: string;
	channelId: string;
	fetch?: FetchLike;
	log: (line: string) => void;
	now?: () => Date;
}

export interface ServerBoard {
	/** Reads the list and brings the message up to date. Never throws. */
	pass: () => Promise<void>;
	start: () => void;
	stop: () => void;
}

export function createServerBoard(deps: ServerBoardDeps): ServerBoard {
	const fetchImpl = deps.fetch ?? fetch;
	const now = deps.now ?? (() => new Date());
	const site = deps.backend.baseUrl.replace(TRAILING_SLASHES, "");
	const discordHeaders = {
		Authorization: `Bot ${deps.botToken}`,
		"Content-Type": "application/json",
	};
	let messageId: string | null = null;
	let botId: string | null = null;
	let lastKey = "";
	let lastSaved = 0;
	let lastProblem = "";
	let timer: ReturnType<typeof setInterval> | null = null;
	let running = false;

	const discord = (path: string, init: RequestInit = {}) =>
		fetchImpl(`${DISCORD_API}${path}`, {
			...init,
			headers: discordHeaders,
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});

	async function readView(): Promise<BoardView> {
		const res = await fetchImpl(`${site}/api/discord/bot/servers`, {
			headers: { Authorization: `Bearer ${deps.backend.token}` },
			method: "GET",
			redirect: "error",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!res.ok) {
			await res.body?.cancel();
			throw new Error(`backend answered ${res.status}`);
		}
		const view = parseView(await res.json());
		if (!view) {
			throw new Error("backend answered an unexpected server list");
		}
		return view;
	}

	/** The list posted before a restart: the bot's own message with the title. */
	async function findOwn(): Promise<string | null> {
		if (!botId) {
			const me = await discord("/users/@me");
			if (!me.ok) {
				throw new Error(`Discord answered ${me.status} on the bot's own user`);
			}
			botId = ((await me.json()) as { id?: string }).id ?? null;
		}
		const res = await discord(
			`/channels/${deps.channelId}/messages?limit=${LOOKBACK}`
		);
		if (!res.ok) {
			throw new Error(`Discord answered ${res.status} reading the channel`);
		}
		const rows = (await res.json()) as {
			author?: { id?: string };
			embeds?: { title?: string }[];
			id: string;
		}[];
		return (
			rows.find(
				(m) => m.author?.id === botId && m.embeds?.[0]?.title === BOARD_TITLE
			)?.id ?? null
		);
	}

	async function save(body: Record<string, unknown>): Promise<void> {
		if (messageId) {
			const res = await discord(
				`/channels/${deps.channelId}/messages/${messageId}`,
				{
					body: JSON.stringify(body),
					method: "PATCH",
				}
			);
			if (res.ok) {
				return;
			}
			if (res.status !== NOT_FOUND) {
				throw new Error(`Discord answered ${res.status} updating the list`);
			}
			deps.log(
				"presence: server list: the message was deleted, posting it again"
			);
			messageId = null;
		}
		const res = await discord(`/channels/${deps.channelId}/messages`, {
			body: JSON.stringify(body),
			method: "POST",
		});
		if (!res.ok) {
			throw new Error(`Discord answered ${res.status} posting the list`);
		}
		messageId = ((await res.json()) as { id?: string }).id ?? null;
		deps.log("presence: server list: posted");
	}

	async function pass(): Promise<void> {
		if (running) {
			return;
		}
		running = true;
		try {
			const view = await readView();
			const key = boardKey(view);
			const at = now();
			if (key === lastKey && at.getTime() - lastSaved < BOARD_REFRESH_MS) {
				return;
			}
			// Also when the last post got no answer: Discord may have made it.
			if (!messageId) {
				messageId = await findOwn();
			}
			await save(boardMessage(view, site, at));
			lastKey = key;
			lastSaved = at.getTime();
			if (lastProblem) {
				deps.log("presence: server list: working again");
				lastProblem = "";
			}
		} catch (err) {
			const problem = err instanceof Error ? err.message : "unknown error";
			// One line per new problem, not one a minute.
			if (problem !== lastProblem) {
				deps.log(`presence: warning: server list: ${problem}`);
				lastProblem = problem;
			}
		} finally {
			running = false;
		}
	}

	return {
		pass,
		start: () => {
			if (timer) {
				return;
			}
			pass();
			timer = setInterval(pass, BOARD_POLL_MS);
		},
		stop: () => {
			if (timer) {
				clearInterval(timer);
				timer = null;
			}
		},
	};
}
