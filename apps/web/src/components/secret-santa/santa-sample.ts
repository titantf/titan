import type { PageResult } from "@hype/contracts/pagination";
import type {
	SantaEventView,
	SantaGiftableItem,
	SantaState,
} from "@hype/contracts/secret-santa";
import {
	defaultSantaSchedule,
	SANTA_SCHEDULE_KEYS,
} from "@hype/contracts/secret-santa";
import type {
	SantaGrinchRow,
	SantaStaffOverview,
	SantaStaffThread,
} from "@hype/contracts/secret-santa-staff";

/**
 * Layout-only samples for the Secret Santa skeletons (Skullet). Never shown:
 * they only give the loading skeleton the shape of the real page.
 */

const YEAR = 2026;

function page<T>(items: T[]): PageResult<T> {
	return { items, limit: 20, page: 1, pages: 1, total: items.length };
}

const GIFT_NAMES = [
	"Team Captain",
	"Mann Co. Supply Crate Key",
	"Strange Rocket Launcher",
	"Bill's Hat",
	"Professional Killstreak Kit",
	"Earbuds",
];

export const SAMPLE_GIFTABLE: PageResult<SantaGiftableItem> = page(
	GIFT_NAMES.map((name, n) => ({
		id: `sample-gift-${n}`,
		image: "",
		itemId: `sample-item-${n}`,
		name,
		quality: "unique",
		type: "cosmetic",
		valueCents: 25_000 + n * 3500,
	}))
);

const SAMPLE_EVENT: SantaEventView = {
	cancelReason: null,
	id: "sample-event",
	joinedCount: 184,
	matched: false,
	minItemValueCents: 5000,
	relinked: false,
	schedule: defaultSantaSchedule(YEAR),
	stage: "signup",
	year: YEAR,
};

/** A signed-in player who can sign up: the commonest first view. */
export const SAMPLE_SANTA_STATE: SantaState = {
	event: SAMPLE_EVENT,
	now: new Date(Date.UTC(YEAR, 11, 5, 12)).toISOString(),
	viewer: {
		banUntil: null,
		eligibility: { eligible: true, missing: [] },
		entry: null,
		incoming: null,
		outgoing: null,
		recipient: null,
		staff: false,
		threads: [],
	},
};

export const SAMPLE_GRINCHES: PageResult<SantaGrinchRow> = page(
	["Heavy Weapons Guy", "Scout Main", "Medic"].map((name, n) => ({
		id: `sample-ban-${n}`,
		liftedAt: null,
		liftReason: null,
		name,
		steamId: `7656119800000000${n}`,
		until: new Date(Date.UTC(YEAR + 1, 11, 1)).toISOString(),
		year: YEAR - 1,
	}))
);

const CHAT = [
	"Hi! Any colour you would like for your gift?",
	"Anything for the Medic would be great, thank you.",
	"Noted. It is wrapped and waiting under the tree.",
	"Merry Christmas!",
];

export const SAMPLE_THREAD: SantaStaffThread = {
	closed: false,
	id: "sample-thread",
	items: CHAT.map((text, n) => ({
		author: n % 2 === 0 ? "Santa player" : "Recipient player",
		createdAt: new Date(Date.UTC(YEAR, 11, 13 + n)).toISOString(),
		from: n % 2 === 0 ? "santa" : "recipient",
		id: `sample-message-${n}`,
		text,
	})),
	recipient: "Recipient player",
	reportedAt: null,
	santa: "Santa player",
};

export const SAMPLE_OVERVIEW: SantaStaffOverview = {
	editable: [...SANTA_SCHEDULE_KEYS],
	event: SAMPLE_EVENT,
	numbers: {
		confirmed: 0,
		dropped: 0,
		grinches: 0,
		joined: 184,
		matched: 0,
		opened: 0,
		returned: 0,
		wrapped: 0,
	},
	seed: null,
};
