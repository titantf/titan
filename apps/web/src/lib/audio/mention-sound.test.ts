/// <reference types="bun" />

/** One sound per mention for all tabs, and not more often than the limit (#2013). */
import { beforeEach, expect, test } from "bun:test";
import { MENTION_SOUND_EVERY_MS } from "@hype/contracts/mention-sounds";
import { sleep } from "bun";

import {
	checkMention,
	listenForMentions,
	type MentionAnswer,
	type MentionState,
	type MentionTools,
	WAKE_AFTER_MS,
} from "./mention-sound";

const SOUND = { file: "free_titan", volume: 70 };

let clock = 0;
let answer: MentionAnswer = { mention: null, sound: null };
let asked = 0;
let state: MentionState = { at: 0, id: null, played: 0 };
let played: string[] = [];
let queue: Promise<void> = Promise.resolve();

const tools: MentionTools = {
	ask: () => {
		asked += 1;
		return Promise.resolve(answer);
	},
	now: () => clock,
	play: ({ file, volume }) => {
		played.push(`${file} ${volume}`);
	},
	read: () => state,
	turn: (work) => {
		queue = queue.then(work);
		return queue;
	},
	write: (next) => {
		state = next;
	},
};

/** A mention `id` arrives `after` milliseconds later in `tabs` tabs. */
async function mention(
	id: string,
	{ after = 0, sound = SOUND as MentionAnswer["sound"], tabs = 1 } = {}
) {
	clock += after;
	answer = { mention: id, sound };
	await Promise.all(Array.from({ length: tabs }, () => checkMention(tools)));
}

beforeEach(() => {
	clock = 1_000_000;
	asked = 0;
	played = [];
	queue = Promise.resolve();
	state = { at: 0, id: null, played: 0 };
});

test("several tabs play a mention once and ask once", async () => {
	await mention("a", { tabs: 4 });
	expect(played).toEqual(["free_titan 70"]);
	expect(asked).toBe(1);
});

test("another notification after it does not play it again", async () => {
	await mention("a");
	await mention("a", { after: 5000 });
	expect(played).toHaveLength(1);
	expect(asked).toBe(2);
});

test("at most one sound in the time of the limit", async () => {
	await mention("a");
	await mention("b", { after: MENTION_SOUND_EVERY_MS - 1 });
	expect(played).toHaveLength(1);
	// Left out for good: it does not play late.
	await mention("b", { after: 1000 });
	expect(played).toHaveLength(1);
	await mention("c", { after: 1000 });
	expect(played).toHaveLength(2);
});

test("no sound when it is switched off or nobody was mentioned", async () => {
	await mention("a", { sound: null });
	clock += 5000;
	answer = { mention: null, sound: null };
	await checkMention(tools);
	expect(played).toEqual([]);
	// Switched on again: the old mention stays silent.
	await mention("a", { after: 5000 });
	expect(played).toEqual([]);
});

test("the unread count asks only when the live hint did not", async () => {
	await mention("a");
	clock += 1000;
	await checkMention(tools, 5000);
	expect(asked).toBe(1);
	clock += 5000;
	await checkMention(tools, 5000);
	expect(asked).toBe(2);
});

test("the first press starts the audio output a moment later, and once", async () => {
	const page = new EventTarget();
	let outputs = 0;
	class Output {
		constructor() {
			outputs += 1;
		}
		resume = () => Promise.resolve();
		suspend = () => Promise.resolve();
	}
	const scope = globalThis as { AudioContext?: unknown; window?: unknown };
	const before = { AudioContext: scope.AudioContext, window: scope.window };
	Object.assign(scope, { AudioContext: Output, window: page });
	try {
		const wait = () => sleep(WAKE_AFTER_MS + 50);
		// Gone before the moment has passed: nothing starts.
		const leave = listenForMentions();
		page.dispatchEvent(new Event("click"));
		leave();
		await wait();
		expect(outputs).toBe(0);

		const stop = listenForMentions();
		page.dispatchEvent(new Event("click"));
		expect(outputs).toBe(0);
		await wait();
		expect(outputs).toBe(1);
		page.dispatchEvent(new Event("keydown"));
		await wait();
		expect(outputs).toBe(1);
		stop();
	} finally {
		Object.assign(scope, before);
	}
});
