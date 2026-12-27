// Test data of /inventory/tickets for the Web shots workflow: the states of
// a player's tickets on top of the set "tickets" (web-shots-balances.mjs), so
// ask for both, such as "tickets tickets-ready". No write reaches titan.tf.

const DAY_MS = 24 * 60 * 60_000;
const fromNow = (days) => new Date(Date.now() + days * DAY_MS).toISOString();

const NOTHING_WAITS = { items: [], tickets: 0, total: 0 };

/** A report, a bug report staff answered and an item, all undecided. */
export const TICKETS_WAITING = () => ({
	items: [
		{
			createdAt: fromNow(-0.2),
			href: "/tickets/1003",
			id: "1003",
			kind: "report",
			replied: false,
			tickets: 1,
			title: "Player report: test player",
		},
		{
			createdAt: fromNow(-2),
			href: "/tickets/1002",
			id: "1002",
			kind: "bug",
			replied: true,
			tickets: 1,
			title: "The spawn door stays shut",
		},
		{
			createdAt: fromNow(-5),
			href: "/workshop/test-item",
			id: "test-item",
			kind: "workshop",
			replied: false,
			tickets: 3,
			title: "Test hat",
		},
	],
	tickets: 5,
	total: 3,
});

const SETTINGS = {
	perReport: 1,
	perWorkshop: 3,
	redeemCost: 10,
	redeemDays: 7,
};

const page =
	(summary, more = {}) =>
	() => ({
		reads: {
			"/api/commerce/tickets": () => ({
				pending: NOTHING_WAITS,
				plusLifetime: false,
				plusUntil: null,
				settings: SETTINGS,
				...summary(),
			}),
			...more,
		},
		writes: [],
	});

/** No tickets yet, and nothing sent in. */
const ticketsNone = page(() => ({ balance: 0, earned: 0, spent: 0 }), {
	"/api/commerce/ledger": () => ({ items: [], nextCursor: null }),
});

/** Enough for two redemptions, with Titan+ still on. */
const ticketsReady = page(() => ({
	balance: 23,
	earned: 33,
	pending: TICKETS_WAITING(),
	plusUntil: fromNow(12),
	spent: 10,
}));

const ticketsLifetime = page(() => ({
	balance: 3,
	earned: 13,
	pending: TICKETS_WAITING(),
	plusLifetime: true,
	plusUntil: "9999-12-31T00:00:00.000Z",
	spent: 10,
}));

/** The sets, by the name that `SHOT_FIXTURES` asks for. */
export const ticketSets = {
	"tickets-lifetime": ticketsLifetime,
	"tickets-none": ticketsNone,
	"tickets-ready": ticketsReady,
};
