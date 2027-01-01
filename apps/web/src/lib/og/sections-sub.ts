/**
 * Share cards of the pages below a section (lib/og/sections.ts): each game of
 * the arcade, each leaderboard, each kind of contract. A link to one of them
 * says its own name; the picture, the type tag and the look are its section's.
 */
import type { SectionCard } from "./sections-pages";

/** What a page below a section says instead; the rest is the section's. */
export interface SubCard extends Partial<SectionCard> {
	line: string;
	title: string;
}

/** Keys are paths without the leading slash; the part above is the section. */
export const SUB_CARDS = {
	"apply/candidates": {
		line: "The players running for Titan moderator, admin and Hero right now. Back the ones you trust.",
		title: "Staff candidates",
	},
	"arcade/bingo": {
		line: "A draw every half hour, one free card each time, and a pot for the first line and the first full card.",
		title: "Bingo",
	},
	"arcade/blackjack": {
		line: "Three tables by stake, up to seven players against the dealer, for lucky coins.",
		title: "Blackjack",
	},
	"arcade/breakthesafe": {
		line: "Guess the 4-digit PIN. Codes already tried are locked out, and whoever opens the safe takes the pot.",
		title: "Break the Safe",
	},
	"arcade/climb": {
		line: "A tower game with TF2 mercs. A new tower every day, the same for everyone.",
		title: "The Climb",
	},
	"arcade/coinflips": {
		line: "One against one for lucky coins, on red or blue. Both put in the same and the winner gets it all.",
		title: "Coinflips",
	},
	"arcade/crash": {
		line: "A multiplier that climbs until it crashes. Cash out your lucky coins in time.",
		title: "Crash",
	},
	"arcade/daily": {
		line: "One free coin a day for three short games: Supply Drop, Payload Push and Locker Match.",
		title: "Daily Games",
	},
	"arcade/farm": {
		line: "Plant a seed, water it with the drips that fill your tank and harvest crops for credits and XP.",
		title: "Titan Farm",
	},
	"arcade/farm/defence": {
		line: "Plant crops that shoot, soak and sap to hold off TF2 robots in five lanes. A new challenge every day.",
		title: "Farm defence",
	},
	"arcade/farm/guilds": {
		line: "A guild buys a plot, grows one big crop, shares the harvest and holds off robot raids.",
		title: "Guild land",
	},
	"arcade/farm/world": {
		line: "Visit the farms of other players, see what grows in their beds and walk on to the farm next door.",
		title: "Farm world",
	},
	"arcade/fishing": {
		line: "Cast a line, strike when the float goes under and reel it in. 24 catches to find.",
		title: "The Old Pond",
	},
	"arcade/fortune": {
		line: "Spin the reels, build TF2 maps one landmark at a time, and attack or raid the maps of other players.",
		title: "Fort Fortune",
	},
	"arcade/jackpot": {
		line: "Put lucky coins in one pot and one player wins them all. A round every half hour.",
		title: "Super Jackpot",
	},
	"arcade/lottery": {
		line: "One lucky coin per ticket and a pot of items from players, drawn every Sunday.",
		title: "Lottery",
	},
	"arcade/mine": {
		line: "Hit the rock for ore, buy helpers that dig while you are away and smelt gold bars.",
		title: "Australium Mine",
	},
	"arcade/mines": {
		line: "Pick how many of the 25 tiles are mines, find the gems and cash out in time.",
		title: "Mines",
	},
	"arcade/plinko": {
		line: "Pick a risk, drop a ball through twelve rows of pegs and get what its slot pays.",
		title: "Plinko",
	},
	"arcade/poker": {
		line: "Texas hold'em for lucky coins: three tables by stake, up to six players at each.",
		title: "Poker",
	},
	"arcade/rhythm": {
		line: "Hit the notes on the beat in four lanes for 40 seconds, with the sounds of Team Fortress 2.",
		title: "Hold the Beat",
	},
	"arcade/roulette": {
		line: "A wheel with one zero, three tables by stake and one spin for everybody at the table.",
		title: "Roulette",
	},
	"arcade/slide": {
		line: "Pick a target from 1.01x to 100x and win it when the reel gets that far.",
		title: "Slide",
	},
	"contracts/campaign": {
		line: "Long-running contract sets that count on their own while you play on our servers.",
		title: "Campaign contracts",
	},
	"contracts/community": {
		line: "One goal for everyone on our servers, new every week. Help and get paid.",
		title: "Community contract",
	},
	"contracts/daily": {
		line: "Contracts that drop while you play on our servers. Finish them for credits and XP.",
		title: "Daily contracts",
	},
	"contracts/elite": {
		line: "The hardest contracts on the board, for players who earned their rank.",
		title: "Elite Class contracts",
	},
	"contracts/guild": {
		line: "The contracts your guild works on together this week and what they pay.",
		title: "Guild contracts",
	},
	"contracts/market": {
		line: "Take a contract from the market, finish it in time and get paid.",
		title: "Contract market",
	},
	"contracts/side": {
		line: "Quick favours from the Contract board: little work, a short clock, paid when you claim.",
		title: "Side Hustle contracts",
	},
	"contracts/team": {
		line: "Team Contracts start on a server during the match. Help your team win one and get paid.",
		title: "Team Contracts",
	},
	"events/past": {
		line: "Every past community event on Titan, newest first: who played and who won.",
		title: "Past events",
	},
	"events/seasonal": {
		line: "Halloween, Smissmas, New Year, Lunar New Year and our birthday: dates, rewards and where to join in.",
		picture: "/og/sections/calendar.webp",
		stage: true,
		title: "Seasonal events",
	},
	"forum/archive": {
		line: "Older threads that went quiet: guides, stories and answers from the community, still there to read.",
		title: "Forum archive",
	},
	"forum/solved": {
		line: "Questions with an accepted answer: servers, items, trading and the site.",
		title: "Solved forum threads",
	},
	"forum/top": {
		line: "The most viewed threads: guides, suggestions and discussions the community keeps coming back to.",
		title: "Top forum threads",
	},
	"forum/trending": {
		line: "The threads the community likes and answers the most right now.",
		title: "Trending forum threads",
	},
	"guilds/discover": {
		line: "Titan guilds that take new members now, and what a guild gives you.",
		title: "Join a guild",
	},
	"leaderboards/activity": {
		line: "The most active members of the community: posts, threads, comments and likes.",
		title: "Activity leaderboards",
	},
	"leaderboards/arcade": {
		line: "The top players by arcade wins: coinflips, Super Jackpots, safes and lotteries.",
		title: "Arcade leaderboards",
	},
	"leaderboards/arcade/breakthesafe": {
		line: "The top 100 players by safes opened.",
		title: "Break the Safe leaderboard",
	},
	"leaderboards/arcade/climb": {
		line: "The top 100 climbers by their best floor of all time.",
		title: "The Climb leaderboard",
	},
	"leaderboards/arcade/coinflips": {
		line: "The top 100 players by coinflips won.",
		title: "Coinflips leaderboard",
	},
	"leaderboards/arcade/farm": {
		line: "The top 100 farmers by crops collected.",
		title: "Titan Farm leaderboard",
	},
	"leaderboards/arcade/fortune": {
		line: "The top 100 builders by stars, from landmarks and maps built, attacks and daily goals.",
		title: "Fort Fortune leaderboard",
	},
	"leaderboards/arcade/jackpot": {
		line: "The top 100 players by Super Jackpot rounds won.",
		title: "Super Jackpot leaderboard",
	},
	"leaderboards/arcade/lottery": {
		line: "The top 100 players by lotteries won.",
		title: "Lottery leaderboard",
	},
	"leaderboards/bounties": {
		line: "Credits on offer, the most wanted players, the top bounty hunters and recent claims.",
		title: "Bounties",
	},
	"leaderboards/career": {
		line: "The top players of all time, by every XP they ever earned.",
		title: "Career leaderboards",
	},
	"leaderboards/countries": {
		line: "Regions and countries ranked against each other by the total XP of their players.",
		title: "Country leaderboards",
	},
	"leaderboards/couples": {
		line: "The married players with the highest couple score, and how long they are married.",
		title: "Couple leaderboards",
	},
	"leaderboards/dodgeball": {
		line: "Titan's TF2 Dodgeball League: the top players by skill rating and rocket speed.",
		title: "Dodgeball League",
	},
	"leaderboards/playtime": {
		line: "The players with the most time on Titan servers.",
		title: "Time played",
	},
	"leaderboards/richest": {
		line: "The richest players on Titan by net worth: credits plus the value of their items.",
		title: "Richest players",
	},
	"leaderboards/seasons": {
		line: "The top 100 of the month, the rewards each place earns and the final standings of past seasons.",
		title: "Seasons",
	},
	"leaderboards/titles": {
		line: "The players who earned the most titles of the day and region owner titles.",
		title: "Most titles",
	},
	"market/bundles": {
		line: "Items players sell together for one price. See every item before you buy, or sell your own.",
		title: "Bundles",
	},
	"missions/runs": {
		line: "Every finished MvM run on Titan: open one for its waves and its players.",
		title: "MvM runs",
	},
	"servers/boosts": {
		line: "Boost a server with Titan+: everyone on it gets +20% XP for 48 hours.",
		title: "Boosts",
	},
	"servers/disconnects": {
		line: "The 50 most recent disconnects: when each player left, the server, the map and the reason.",
		title: "Disconnects",
	},
	"shop/seasonal": {
		line: "Items the shop sells for a limited time, with the time each one has left.",
		title: "Seasonal shop",
	},
	"stats/chat": {
		line: "Chat messages on Titan's servers by hour, by day and by day of the week.",
		title: "Chat statistics",
	},
	"stats/games": {
		line: "Game sessions and playtime on Titan's servers by hour, by day and by day of the week.",
		title: "Game statistics",
	},
	"stats/players": {
		line: "How many people play: the last 24 hours, the peak of every day and the busiest hours.",
		title: "Player statistics",
	},
	"stats/servers": {
		line: "Sessions and playtime of every Titan server, for the last day, week, month and year.",
		title: "Server statistics",
	},
	"supply/exclusives": {
		line: "Goods limited by stock or by time, or sold nowhere else on titan.tf.",
		title: "Exclusives",
	},
	"supply/stock": {
		line: "What the Supply Store always has: supply goods, EXP packs and gifts.",
		title: "Always in stock",
	},
	"support/topics": {
		line: "Questions players asked support and made public: read the answers and help others.",
		title: "Public support topics",
	},
	"titles/weekly": {
		line: "Who owns each region this week, who owned it the most and who leads the race for the next.",
		title: "Weekly titles",
	},
	"workshop/collections": {
		line: "Ordered lists of workshop maps, items and missions that players put together.",
		title: "Workshop collections",
	},
	"workshop/contracts": {
		line: "Contracts designed and paid for by players. Finish one in time and get paid.",
		title: "Workshop contracts",
	},
	"workshop/designer": {
		line: "Make a name tag, title, paint, sound, trail, emote or badge, and see it as the game will.",
		title: "Item Designer",
	},
} as const satisfies Record<string, SubCard>;
