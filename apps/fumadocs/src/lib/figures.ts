/**
 * The figures of the docs: the pictures behind `<Figure name="..." />`.
 *
 * Each name has two pre-rendered, standalone SVG files in `public/figures`:
 * `<name>.light.svg` and `<name>.dark.svg`. `width` and `height` are the
 * picture's own size in px (it is never shown wider), `alt` is its text
 * alternative: one short sentence for a drawing that opens a section, all the
 * facts for a diagram that shows some. To add a figure, put both files in
 * `public/figures` and add an entry here; `figures.test.ts` checks the two
 * against each other.
 */
export interface FigureEntry {
	alt: string;
	height: number;
	width: number;
}

export const figures = {
	api: {
		alt: "Drawing: a junction box with cables from several devices plugged in, one box for every client.",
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
		alt: "Drawing: a locked safe with a four-digit code, and three players waiting in front of it.",
		height: 460,
		width: 720,
	},
	"challenge-set-states": {
		alt: "Flow chart: the states of a challenge set and what moves it between them.",
		height: 348,
		width: 656,
	},
	"commit-reveal": {
		alt: "Sequence diagram: the hash is published before you play and the seed after, so you can check the result was fixed in advance.",
		height: 622,
		width: 811,
	},
	community: {
		alt: "Drawing: a telephone switchboard with a cord between two jacks, and a group of players beside it.",
		height: 460,
		width: 720,
	},
	"currencies-map": {
		alt: "A hand-drawn map of the four currencies. Each row reads left to right: how you earn it, the balance, and what you spend it on. Credits come from levelling up, selling items to the shop or on the Black Market, Break the Safe, selling gems, gift cards and promotion codes, and pay for the item shop, Black Market listings and bundles, gift cards and trades. Gems come from a gem drop every 3 minutes of play on any server, promotion codes and trades, and pay for Titan+ gift passes and EXP packs, or are sold for credits or TF2 metal. One gem sells for $0.30 in credits. Lucky coins come one a minute on the servers, two on Mondays, plus one per round you win, pay for lottery tickets at 1 coin and Break the Safe attempts at 5 coins, and reset to 0 after the weekly lottery draw. Reward tickets come from a report that staff approve or a Workshop item that staff accept, and pay for Titan+ time.",
		height: 540,
		width: 834,
	},
	economy: {
		alt: "Drawing: a shop till with notes, gems and coins in its drawer, next to an open chest and trading cards.",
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
		alt: "Drawing: a ticket gate with four steps in front of it, and a new player on the first step.",
		height: 460,
		width: 720,
	},
	help: {
		alt: "Drawing: a front desk with a call bell, and a player waiting for an answer.",
		height: 460,
		width: 720,
	},
	legal: {
		alt: "Drawing: a seal press on three documents: the rules, the terms and the privacy policy.",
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
	progression: {
		alt: "Drawing: a stair of seven steps with more gems on every step, and a player on the fourth step.",
		height: 460,
		width: 720,
	},
	"report-evidence": {
		alt: "Flow chart: what to include in a report, by what you are reporting: a player, a bug or exploit, or a post, comment or forum thread.",
		height: 726,
		width: 802,
	},
	rules: {
		alt: "Drawing: a judge's gavel on its block, and a player standing in front of it.",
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
		alt: "Drawing: a server rack with one unit pulled out, and six players in front of it.",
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
