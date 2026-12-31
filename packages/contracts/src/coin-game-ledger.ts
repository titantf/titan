// The wallet history sentences of Coinflips and the Super Jackpot, played with
// Lucky Coins (#1770), spread into LEDGER_REASONS (./ledger.ts). No imports:
// client components read them from there. A bounty paid back (#3842) is in
// credits; it is here with the other games.
export const COIN_GAME_LEDGER_REASONS = {
	"casino.bingo.returned": {
		group: "casino",
		text: "Lucky Coins back from a bingo draw",
	},
	"casino.bingo.stake": { group: "casino", text: "Bought bingo cards" },
	"casino.bingo.won": { group: "casino", text: "Won at bingo" },
	"casino.blackjack.returned": {
		group: "casino",
		text: "Lucky Coins back from a blackjack round",
	},
	"casino.blackjack.stake": { group: "casino", text: "Bet on blackjack" },
	"casino.blackjack.won": { group: "casino", text: "Paid at blackjack" },
	"casino.bounty.back": { group: "casino", text: "Bounty paid back" },
	"casino.coinflip.returned": {
		group: "casino",
		text: "Lucky Coins back from a coinflip",
	},
	"casino.coinflip.stake": {
		group: "casino",
		text: "Lucky Coins put into a coinflip",
	},
	"casino.coinflip.won": { group: "casino", text: "Won a coinflip" },
	"casino.crash.returned": {
		group: "casino",
		text: "Lucky Coins back from a crash round",
	},
	"casino.crash.stake": { group: "casino", text: "Bet on crash" },
	"casino.crash.won": { group: "casino", text: "Cashed out at crash" },
	"casino.jackpot.returned": {
		group: "casino",
		text: "Lucky Coins back from the Super Jackpot",
	},
	"casino.jackpot.stake": {
		group: "casino",
		text: "Lucky Coins put into the Super Jackpot",
	},
	"casino.jackpot.won": { group: "casino", text: "Won the Super Jackpot" },
	"casino.mines.returned": {
		group: "casino",
		text: "Lucky Coins back from a round of Mines",
	},
	"casino.mines.stake": { group: "casino", text: "Bet on Mines" },
	"casino.mines.won": { group: "casino", text: "Cashed out at Mines" },
	"casino.plinko.returned": {
		group: "casino",
		text: "Lucky Coins back from a round of Plinko",
	},
	"casino.plinko.stake": { group: "casino", text: "Bet on Plinko" },
	"casino.plinko.won": { group: "casino", text: "Paid at Plinko" },
	"casino.poker.returned": {
		group: "casino",
		text: "Lucky Coins back from a closed poker table",
	},
	"casino.poker.stake": {
		group: "casino",
		text: "Lucky Coins taken to a poker table",
	},
	"casino.poker.won": {
		group: "casino",
		text: "Lucky Coins taken home from a poker table",
	},
	"casino.rhythm.returned": {
		group: "casino",
		text: "Lucky Coins back from a round of Hold the Beat",
	},
	"casino.rhythm.stake": {
		group: "casino",
		text: "Started a round of Hold the Beat",
	},
	"casino.rhythm.won": { group: "casino", text: "Paid at Hold the Beat" },
	"casino.roulette.returned": {
		group: "casino",
		text: "Lucky Coins back from a roulette round",
	},
	"casino.roulette.stake": { group: "casino", text: "Bet on roulette" },
	"casino.roulette.won": { group: "casino", text: "Won at roulette" },
	"casino.slide.returned": {
		group: "casino",
		text: "Lucky Coins back from a round of Slide",
	},
	"casino.slide.stake": { group: "casino", text: "Bet on Slide" },
	"casino.slide.won": { group: "casino", text: "Won at Slide" },
	"casino.votebet.returned": {
		group: "casino",
		text: "Lucky Coins back from a bet on a vote",
	},
	"casino.votebet.stake": { group: "casino", text: "Bet on a vote" },
	"casino.votebet.won": { group: "casino", text: "Won a bet on a vote" },
} as const;
