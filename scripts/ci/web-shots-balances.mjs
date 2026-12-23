// Test data of the player's own balances for the Web shots workflow, the
// sets "wallet" and "safe-try" of web-shots-fixtures.mjs. No write reaches
// titan.tf.

/** A test wallet's closing balances for 30 days, ending on `balance`. */
const walletSeries = (balance) =>
	Array.from({ length: 30 }, (_, day) =>
		Math.round(balance * (0.55 + (0.45 * day) / 29 + 0.04 * Math.sin(day)))
	).with(-1, balance);

const testWallet = (currency, balance, change24h) => ({
	balance,
	change24h,
	currency,
	series: walletSeries(balance),
});

/** The balance chip's wallet ("refetch" first, then press the chip). */
export const wallet = (viewer) => () => ({
	reads: {
		"/api/commerce/tickets": () => ({
			balance: 3,
			earned: 8,
			plusLifetime: false,
			plusUntil: null,
			settings: { perReport: 1, perWorkshop: 3, redeemCost: 10, redeemDays: 7 },
			spent: 5,
		}),
		"/api/commerce/wallets": () => ({
			days: 30,
			wallets: [
				testWallet("credits", 5_000_000, 125_000),
				testWallet("gems", 640, 40),
				testWallet("luckycoins", 1200, -300),
			],
		}),
		"/api/core/viewer": () => ({
			...viewer,
			balances: { credits: 5_000_000, gems: 640, luckycoins: 1200, tokens: 0 },
		}),
	},
	writes: [],
});

const TRY_CODE = /^\/api\/casino\/safe\/try$/;

/** Trying a wrong code at Break the Safe ("refetch" first); the safe is live. */
export const safeTry = (viewer) => () => {
	const cost = 5;
	let luckycoins = 1200;
	let pot = 0;
	const tried = [];
	return {
		reads: {
			"/api/casino/safe": (live) => {
				pot = Math.max(pot, live.safe.pot);
				return {
					...live,
					luckycoins,
					myAttempts: tried.length,
					safe: { ...live.safe, pot },
					triedCodes: [...live.triedCodes, ...tried],
				};
			},
			"/api/core/viewer": () => ({
				...viewer,
				balances: { credits: 5_000_000, gems: 0, luckycoins, tokens: 0 },
			}),
		},
		writes: [
			{
				answer: (_match, { code }) => {
					tried.push(code);
					luckycoins -= cost;
					pot += 300;
					return { exploded: false, luckycoins, pot, result: "failed" };
				},
				method: "POST",
				path: TRY_CODE,
			},
		],
	};
};
