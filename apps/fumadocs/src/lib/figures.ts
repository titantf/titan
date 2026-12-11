/**
 * The figures of the docs: the pictures behind `<Figure name="..." />`.
 *
 * Each name has two pre-rendered, standalone SVG files in `public/figures`:
 * `<name>.light.svg` and `<name>.dark.svg`. `width` and `height` are the
 * picture's own size in px (it is never shown wider), `alt` is its text
 * alternative. To add a figure, put both files in `public/figures` and add an
 * entry here; `figures.test.ts` checks the two against each other.
 */
export interface FigureEntry {
	alt: string;
	height: number;
	width: number;
}

export const figures = {
	api: {
		alt: "A junction box on a workbench. Its front panel has a row of five identical sockets, one for each client that uses the same API: the website, the mobile app, the browser extension, Titan Desktop and the trade bot. Cables from a handset and a small desktop unit are plugged into two of them. Its side has five key switches, each with its own key in it: the five server-to-server integrations each use their own token. On top, a dial with four equal steps has its needle on the first step, because the default request size limit is a quarter of the largest one, and a row of five set knobs stands for the five conventions every endpoint follows.",
		height: 460,
		width: 720,
	},
	"api-idempotency": {
		alt: "Sequence diagram: how the API answers retries that carry an Idempotency-Key.",
		height: 529,
		width: 545,
	},
	"boost-stack": {
		alt: "A hand-drawn bar that shows how boosts add up, for the example on this page: a Friday at 22:00, two hours into a session on a daily-raid server. The base Time Played reward is 85 XP. Double XP Friday adds 200 percent, the daily raid adds 200 percent and the two-hour session supercharge adds 200 percent, each worth 170 XP. The bonuses are added together, not multiplied: 85 times 1 plus 6 is 595 XP.",
		height: 268,
		width: 744,
	},
	"break-the-safe-round": {
		alt: "Flow chart: one Break the Safe round. Wrong codes and the hourly growth raise the pot until someone opens the safe or it explodes at $50,000.",
		height: 576,
		width: 635,
	},
	casino: {
		alt: "A safe on a workbench. Its door has a row of four code wheels, one for each digit of the code, above a three-spoke handle. A coin slot on the side has a coin half way in, with a stack of five coins on a tray below: the price of one try. A small sealed strongbox sits on top of the safe: the code is fixed and sealed before anyone guesses. Three players wait in front of the door.",
		height: 460,
		width: 720,
	},
	"challenge-set-states": {
		alt: "Flow chart: the states of a challenge set and what moves it between them.",
		height: 348,
		width: 656,
	},
	"coinflip-round": {
		alt: "Flow chart: a coinflip from creation to cancellation or payout.",
		height: 462,
		width: 601,
	},
	"commit-reveal": {
		alt: "Sequence diagram: the hash is published before you play and the seed after, so you can check the result was fixed in advance.",
		height: 622,
		width: 811,
	},
	community: {
		alt: "A telephone switchboard on a workbench. Its upright panel has eight jacks in two rows, one for each community feature: feed, events, workshop, votes, party board, chat, emotes and couples. Two patch cords hang between jacks. The coloured cord is the live line, from the chat jack with its lamp on to the emotes jack, because emotes are typed in chat. The plain cord joins the party board to the feed, where each new party is announced. On the desk are three keys for the three answers to an event invitation, one of them thrown, a selector with seven stops for the seven daily raid gamemodes, and the operator's handset. A party of five players stands on a plate beside the desk and a couple shares one mat in front of it.",
		height: 460,
		width: 720,
	},
	"currencies-map": {
		alt: "A hand-drawn map of the three currencies. Each row reads left to right: how you earn it, the balance, and what you spend it on. Credits come from levelling up, selling items to the shop or on the Black Market, Break the Safe, selling gems, gift cards and promotion codes, and pay for the item shop, Black Market listings and mystery boxes, gift cards and trades. Gems come from a gem drop every 3 minutes of play on any server, promotion codes and trades, and pay for Titan+ gift passes and EXP packs, or are sold for credits or TF2 metal. One gem sells for $0.30 in credits. Lucky coins come one a minute on the servers, two on Mondays, plus one per round you win, pay for lottery tickets at 1 coin and Break the Safe attempts at 5 coins, and reset to 0 after the weekly lottery draw.",
		height: 440,
		width: 834,
	},
	economy: {
		alt: "A shop till on a workbench with its cash drawer pulled open. The drawer has three compartments, one for each currency: a banded bundle of notes for credits, six gems, and lucky coins in a stack of five and a single coin. Above the drawer three steps carry the keys: five menu keys, four sort keys and three keys for buying one, five or ten copies. A display on the head shows ten bars with six raised: selling an item back to the shop pays 60 percent. A receipt comes out of the top and a crank sits on the side. Beside the till an opened chest holds the one item it gives, and nine trading cards, the set named The Nine, sit three by three in a binder page.",
		height: 460,
		width: 720,
	},
	"event-review": {
		alt: "Flow chart: a new event is reviewed by the moderation team before it appears in the calendar, and goes back to review when a player edits it.",
		height: 280,
		width: 609,
	},
	"gems-to-metal-order": {
		alt: "Flow chart: a gems to TF2 metal order, from placing it to the three ways it can end: delivered, failed or refunded.",
		height: 409,
		width: 883,
	},
	"getting-started": {
		alt: "A waist-high ticket gate on a workbench. One card reader on the gate holds one pass card: making an account takes a single step, signing in with Steam or simply joining a server. A three-arm turnstile hangs from the gate and a plain post stands on the other side of the lane. Four floor plates lead up to the gate, one for each step of starting to play: find a server, install the content pack, set up your settings and read the rules. A new player stands on the first plate. Past the gate a tray has five compartments, one for each thing you earn by playing: a bar meter for experience points, a stack of coins for credits, a gem, one large lucky coin and a small chest for the chests you get when you level up.",
		height: 460,
		width: 720,
	},
	help: {
		alt: "A front desk set on a workbench. A call bell stands at the front with a player waiting before it: ring it to open a ticket and talk to the staff. Beside it a ticket spike holds five paper slips, the most tickets you can open in ten minutes. A blank form on a clipboard has three boxes: category, subject and message. At the back a sorter has nine pigeonholes, one for each group of ticket categories, and each hole holds one card per category in its group. Next to it stand three stacked trays, one for each ticket status: open, support reply and closed.",
		height: 460,
		width: 720,
	},
	"house-cut": {
		alt: "Flow chart: how the house cut picks at most one item from the pot.",
		height: 461,
		width: 591,
	},
	"jackpot-round-end": {
		alt: "Flow chart: when a Super Jackpot round is drawn, waits for a second player or is cancelled.",
		height: 658,
		width: 725,
	},
	legal: {
		alt: "A notary's seal press on a workbench. Its lever is down and the round die on the end of the ram presses a fan of three documents, one for each legal page: the community rules, the terms of service and the privacy policy. The top sheet is the terms, with fifteen ruled lines for its fifteen sections. The two sheets under it show seven lines each, for the seven sections of the rules and of the privacy policy. A closed padlock stands on the privacy sheet. A fountain pen lies on its rest in front of the press, next to an ink bottle.",
		height: 460,
		width: 720,
	},
	"level-curve": {
		alt: "A hand-drawn chart of level against total XP. The line climbs steeply to level 25 at 25,000 XP, because each of the first 25 levels costs 1,000 XP. After that it flattens: every level costs 20,000 XP, so level 26 is at 45,000 XP and level 35 at 225,000 XP.",
		height: 414,
		width: 784,
	},
	"lottery-week": {
		alt: "Flow chart: one lottery week, with tickets, the pot, the Sunday draw and the lucky coin reset.",
		height: 506,
		width: 774,
	},
	"market-listing-lifecycle": {
		alt: "Flow chart: what happens to an item you list on the Black Market.",
		height: 317,
		width: 552,
	},
	"progress-sync": {
		alt: "Sequence diagram: progress travels both ways between the game servers and the website.",
		height: 208,
		width: 533,
	},
	progression: {
		alt: "A stepped stand on a workbench: a stair of seven steps, one for each day of the activity post streak. Every step has a tray with as many gem seats as its day, one on the first step up to seven on the top step, because each day pays more than the day before. A player pawn stands on the fourth step, which is lit. The seats of the three steps behind it are empty, and the gems of the fourth step and the steps above still wait in their seats. At the foot of the stair, a tray with five card slots holds four cards: a player can hold up to five quests at once.",
		height: 460,
		width: 720,
	},
	"report-evidence": {
		alt: "Flow chart: what to include in a report, by what you are reporting: a player, a bug or exploit, or a post, comment or forum thread.",
		height: 726,
		width: 802,
	},
	rules: {
		alt: "A judge's gavel on a workbench. Its head lies on a round sound block and its handle rests in a forked cradle, both fixed to one stand. Along the front of the stand a strip carries seven lamps, one for each place the rules apply, with the first one lit. In front stand six rule cards in a rack, one for each gamemode with rules of its own, and a stack of four rulebooks, one for each group of rules. A single player stands on a mat before the block.",
		height: 460,
		width: 720,
	},
	"seed-hmac-draw": {
		alt: "Sequence diagram: how a lottery or giveaway winner is drawn from the seeds, and how you check it.",
		height: 765,
		width: 811,
	},
	"sell-back-price": {
		alt: "Flow chart: what the shop pays when you sell an item back, and which items cannot be sold back.",
		height: 424,
		width: 772,
	},
	"server-row": {
		alt: "A hand-drawn sketch of one row in the server list, with notes on how to read it. The row starts with the server's country and number, then its name. A lock means the server has a password. The map name is shown without its gamemode prefix: koth_harvest shows as Harvest. The player count is the players, and players still connecting, out of slots. The small class icons are the registered players on the server, coloured by team: hover one to see the player's level, class, team and session time. The three buttons at the end connect you through Steam, copy the IP address, or show the server's technical details. The server name and the numbers in the sketch are examples.",
		height: 346,
		width: 836,
	},
	servers: {
		alt: "A server rack cabinet on a workbench. It holds eight units, one for each named section of the server list: five tall units above three slim ones. The top unit is pulled out and lit: it is the section of servers looking for players, the one you join, and its face has the three buttons found at the end of every server row. Three lamps on top stand for the three regions that always have a card at the top of the list, and three cables for the same regions run from a patch panel on the side down to floor sockets. The patch panel has twenty ports, one for each location a sponsored server can run in. Six players stand in front of the rack beside a supply crate, because supplies only appear with at least six players on a server.",
		height: 460,
		width: 720,
	},
	"sign-in-with-steam": {
		alt: "Sequence diagram: you sign in on Steam's own website. Steam tells titan.tf your Steam ID, and titan.tf takes your display name, avatar and country from your public Steam profile.",
		height: 537,
		width: 812,
	},
	"sponsored-server-order": {
		alt: "Flow chart: a sponsored server from order to setup, and what happens when an invoice is not paid within 10 days.",
		height: 816,
		width: 611,
	},
	"ticket-statuses": {
		alt: "Flow chart: the three ticket statuses. A ticket is Open when it is new or you just replied, Support Reply when the support team replied, and Closed until you reply to reopen it.",
		height: 376,
		width: 632,
	},
	"titan-plus-keys-order": {
		alt: "Sequence diagram: paying for Titan+ with TF2 keys, step by step.",
		height: 533,
		width: 815,
	},
	"titan-week": {
		alt: "A hand-drawn week planner, Monday to Sunday. Monday: 2 lucky coins a minute instead of 1, and the weekly playtime tiers reset at 00:00 UTC. Wednesday: the weekly community challenge runs until 00:00 UTC+8. Friday: Double XP, plus 200 percent, and another 200 percent with titan.tf in your name. Saturday and Sunday: 1 extra gem per drop with titan.tf in your Steam name. Sunday at 00:00 UTC+8: the lottery is drawn and everyone's lucky coins reset to 0. Two bars run under the whole week: twilight hours from 00:00 to 08:59 give plus 400 percent XP and 3 extra gems per drop, and the daily raid gamemode, picked every day at 00:01 UTC, gives plus 200 percent XP and 1 extra gem per drop on its servers.",
		height: 396,
		width: 808,
	},
	"trade-offer-lifecycle": {
		alt: "Flow chart: the five ways a pending trade offer can end.",
		height: 412,
		width: 882,
	},
	"workshop-outcomes": {
		alt: "Flow chart: the three ways a pending Workshop submission can end.",
		height: 326,
		width: 771,
	},
} as const satisfies Record<string, FigureEntry>;

export type FigureName = keyof typeof figures;

export function isFigureName(value: string): value is FigureName {
	return Object.hasOwn(figures, value);
}
