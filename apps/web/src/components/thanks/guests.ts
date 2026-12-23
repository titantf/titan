// Everyone at the 2026 Gathering (#1354, event #1057, 20 Dec 2026 11:45 to
// 13:00 UTC): the 69 players the gathering's Christmas challenge pack went
// to on our servers (set 6b27a0eb, finishers marked), anyone else on the HK
// x1000 server during it, then the Discord event's interested list. A Discord
// name counts once when its titan account links to a player here (or the
// names match). Colour tags are taken out of names; the titan bot is left out.
// Two crude or political Steam names read "Guest" (`renamed`: their merc still
// stands, without their name, picture or profile link).
// Pulled on 21 Dec by Engineer 10 (challenge leaderboard, Discord event:
// Shared/design/titan-1354-attendees-discord.json) and Infra 3 (prod sessions
// and account links: Shared/design/titan-1354-prod.json).

import type { PlayerCard, PlayerCards } from "@hype/contracts/social";

export interface GatheringGuest {
	/** In the Discord event too. */
	discord?: true;
	/** Finished all of the pack's tasks. */
	finished?: true;
	host?: true;
	name: string;
	/** Shown as `name` only, never by their Steam name or picture. */
	renamed?: true;
	/** Played on our servers: their worn look dresses their merc. */
	steamId?: string;
}

/** One key a guest: their Steam account, else their Discord name. */
export function guestKey(guest: GatheringGuest): string {
	return guest.steamId ?? `discord:${guest.name}`;
}

export const GATHERING = {
	eventPath: "/events/6b1ee5cc63b29c9a44fd5437",
	/** When the gathering started (ms): each guest wears the look nearest it. */
	startedAt: Date.UTC(2026, 11, 20, 11, 45),
} as const;

export const GUESTS: readonly GatheringGuest[] = [
	{ discord: true, host: true, name: "Sike", steamId: "76561198260189737" },
	{
		discord: true,
		finished: true,
		name: "Lecubon",
		steamId: "76561198207835259",
	},
	{
		discord: true,
		finished: true,
		name: "【LCÉ】David",
		steamId: "76561199221932590",
	},
	{
		finished: true,
		name: "Fallen Sérénade [TRK]",
		steamId: "76561199113846641",
	},
	{
		discord: true,
		finished: true,
		name: "Cecil™",
		steamId: "76561198178577129",
	},
	{
		discord: true,
		finished: true,
		name: "Poot Man",
		steamId: "76561198234372736",
	},
	{
		discord: true,
		finished: true,
		name: "鏈叔叔Chains",
		steamId: "76561198363526293",
	},
	{
		discord: true,
		finished: true,
		name: "Shadow_The_Worm | Titan.T",
		steamId: "76561198385361387",
	},
	{ finished: true, name: "BigChinYay (BCY)", steamId: "76561199025160645" },
	{ finished: true, name: "Chira", steamId: "76561198055905534" },
	{ finished: true, name: "GorillaOnTheLoose", steamId: "76561198058921106" },
	{ finished: true, name: "WANgee", steamId: "76561199751769603" },
	{ finished: true, name: "Damn", steamId: "76561199199959574" },
	{
		discord: true,
		finished: true,
		name: "Big Sam",
		steamId: "76561198175440602",
	},
	{
		finished: true,
		name: "채소를 좋아하는 문어",
		steamId: "76561199774291920",
	},
	{ finished: true, name: "not_navyblue", steamId: "76561199026795791" },
	{ name: "Fez The Devil", steamId: "76561198114752613" },
	{ name: "ApertureGamingRobot", steamId: "76561198271506578" },
	{ discord: true, name: "Cat drugs", steamId: "76561199177318547" },
	{ discord: true, name: "SFD... ⇄ Assists", steamId: "76561199484813677" },
	{ name: "Jun", steamId: "76561198150168925" },
	{ name: "Guest", renamed: true, steamId: "76561199120169067" },
	{ discord: true, name: "Taxi Driver", steamId: "76561198118055592" },
	{ name: "супер солдат", steamId: "76561199643182749" },
	{ name: "noki", steamId: "76561198988076380" },
	{ name: "raqeeb3317", steamId: "76561198759827858" },
	{ name: "soldier_01der", steamId: "76561197963798122" },
	{ name: "MrHandler", steamId: "76561198384137679" },
	{ discord: true, name: "myst", steamId: "76561198088419275" },
	{ name: "fk456", steamId: "76561198202308457" },
	{ name: "Eightsheer", steamId: "76561198209119545" },
	{ name: "Fool's Mate", steamId: "76561198595062644" },
	{ discord: true, name: "Coffee", steamId: "76561198035180798" },
	{ name: "ADRIAN", steamId: "76561198788524098" },
	{ name: "pooplock", steamId: "76561198802225304" },
	{ discord: true, name: "Kuyuzi", steamId: "76561198202700685" },
	{ name: "AxelFourth", steamId: "76561198133404328" },
	{ name: "HypnoJerk", steamId: "76561198031384221" },
	{ name: "SonThanhVN", steamId: "76561198418758543" },
	{ name: "UDK", steamId: "76561198111328983" },
	{ name: "Akurian", steamId: "76561198253077058" },
	{ name: "mango aura", steamId: "76561199174588488" },
	{ name: "shin.g", steamId: "76561199001624775" },
	{ name: "SilverShade54", steamId: "76561198067796096" },
	{ name: "zombie (anti-robot AI)", steamId: "76561198034932214" },
	{ name: "fleebert", steamId: "76561199219625644" },
	{ name: "yosvanydollente1997", steamId: "76561199880579197" },
	{ name: "claira 🔪", steamId: "76561198241032966" },
	{ name: "Sib3lius", steamId: "76561198987746141" },
	{ name: "filippchik1002001", steamId: "76561198699738991" },
	{ name: "Guest", renamed: true, steamId: "76561199040348289" },
	{ name: "jycjyc0519", steamId: "76561198739651243" },
	{ name: "unknown", steamId: "76561199780785340" },
	{ name: "Toaster man", steamId: "76561199183229667" },
	{ name: "Cake25217", steamId: "76561198137455542" },
	{ name: "中国入", steamId: "76561199864855767" },
	{ name: "Question", steamId: "76561199848856098" },
	{ name: "friifirepozvaddrug8", steamId: "76561198593452624" },
	{ name: "theyellowspiderman", steamId: "76561199325147413" },
	{ name: "[OT] Headless", steamId: "76561198099949355" },
	{ name: "Don't Scare Me Plzz", steamId: "76561198378499199" },
	{ name: "cauajhones", steamId: "76561199025346398" },
	{ name: "PaKoBo", steamId: "76561199177930064" },
	{ name: "GFredbear", steamId: "76561199428494329" },
	{ name: "N.E_E.Tgm", steamId: "76561198273088583" },
	{ name: "Siho", steamId: "76561199844277611" },
	{ name: "RROBO.TV", steamId: "76561199472654213" },
	{ name: "acardrien", steamId: "76561198592348201" },
	{ name: "killa2004", steamId: "76561197971129452" },
	{ name: "templeswag", steamId: "76561198311079105" },
	{ discord: true, name: "the gorilla" },
	{ discord: true, name: "iKiroZz" },
	{ discord: true, name: "panorama 🍂" },
	{ discord: true, name: "awhp" },
	{ discord: true, name: "Unsaken" },
	{ discord: true, name: "Aperture Science Robot(TM)" },
	{ discord: true, name: "Alepheia" },
];

/** The SteamID64s of everyone who played, for one read of their cards. */
export const GUEST_STEAM_IDS: readonly string[] = GUESTS.flatMap(
	(guest) => guest.steamId ?? []
);

/**
 * The live player cards as this page shows them: a renamed guest keeps their
 * level and nothing that says who they are.
 */
export function guestPlayers(
	cards: PlayerCards | null
): Record<string, PlayerCard> {
	const players = { ...cards?.players };
	for (const { name, renamed, steamId } of GUESTS) {
		const card = steamId ? players[steamId] : undefined;
		if (renamed && steamId && card) {
			players[steamId] = {
				avatar: "",
				badge: null,
				birthday: false,
				flair: null,
				level: card.level,
				name,
				nameColor: "",
				plus: false,
				rebirths: card.rebirths,
				steamId,
				tags: null,
			};
		}
	}
	return players;
}
