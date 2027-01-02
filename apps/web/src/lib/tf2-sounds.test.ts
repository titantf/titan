/// <reference types="bun" />

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { GET } from "../app/tf2-sounds/[file]/route";
import { TF2_SOUNDS, tf2SoundSource, tf2SoundUrl } from "./tf2-sounds";

const g = globalThis as unknown as Record<string, unknown>;
const realFetch = globalThis.fetch;

const get = (file: string) =>
	GET(new Request(`http://localhost/tf2-sounds/${file}`), {
		params: Promise.resolve({ file }),
	});

afterEach(() => {
	globalThis.fetch = realFetch;
});

describe("the list", () => {
	test("every sound has a same-origin address and a FastDL file", () => {
		for (const name of TF2_SOUNDS) {
			expect(tf2SoundUrl(name)).toBe(`/tf2-sounds/${name}.mp3`);
			expect(tf2SoundSource(`${name}.mp3`)).toBe(
				`https://zeus.titan.tf/tf/resource/hype-web/sounds/${name}.mp3`
			);
		}
	});

	test("nothing else is passed on", () => {
		for (const file of ["coins", "coins.wav", "../coins.mp3", "toString.mp3"]) {
			expect(tf2SoundSource(file)).toBeNull();
		}
	});
});

describe("GET /tf2-sounds/<name>.mp3", () => {
	test("an unknown name is refused without asking FastDL", async () => {
		let asked = 0;
		globalThis.fetch = (() => {
			asked += 1;
			return Promise.resolve(new Response("x"));
		}) as unknown as typeof fetch;
		expect((await get("passwd.mp3")).status).toBe(404);
		expect(asked).toBe(0);
	});

	test("a file FastDL does not have is a 404, not an error", async () => {
		globalThis.fetch = (() =>
			Promise.resolve(
				new Response("no", { status: 404 })
			)) as unknown as typeof fetch;
		expect((await get("shield.mp3")).status).toBe(404);
	});

	test("FastDL out of reach is a 502 nobody keeps", async () => {
		globalThis.fetch = (() =>
			Promise.reject(new Error("down"))) as unknown as typeof fetch;
		const response = await get("shield.mp3");
		expect(response.status).toBe(502);
		expect(response.headers.get("cache-control")).toBe("no-store");
	});

	test("the longest item sound fits, a file over 1 MB does not", async () => {
		const answer = (bytes: number) => {
			globalThis.fetch = (() =>
				Promise.resolve(
					new Response(new Uint8Array(bytes))
				)) as unknown as typeof fetch;
		};
		answer(1024 * 1024 + 1);
		expect((await get("music-fortress_reel.mp3")).status).toBe(404);
		answer(806_288);
		expect((await get("music-fortress_reel.mp3")).status).toBe(200);
	});

	test("a file is fetched once with the site's referer, then kept", async () => {
		const asked: [string, unknown][] = [];
		globalThis.fetch = ((url: string, init: RequestInit) => {
			asked.push([url, init.headers]);
			return Promise.resolve(new Response(new Uint8Array([1, 2, 3])));
		}) as unknown as typeof fetch;
		const first = await get("coins.mp3");
		expect(first.status).toBe(200);
		expect(first.headers.get("content-type")).toBe("audio/mpeg");
		expect((await first.arrayBuffer()).byteLength).toBe(3);
		expect((await (await get("coins.mp3")).arrayBuffer()).byteLength).toBe(3);
		expect(asked).toEqual([
			[
				"https://zeus.titan.tf/tf/resource/hype-web/sounds/coins.mp3",
				{ Referer: "https://titan.tf/" },
			],
		]);
	});
});

describe("the player", () => {
	const started: { loop: boolean; stoppedAt: number | null }[] = [];
	/** The time each start asked for; nothing for "now". */
	const startedAt: (number | undefined)[] = [];
	let onVisibility: (() => void) | null = null;
	let choice: string | null = null;
	const kept = {
		AudioContext: g.AudioContext,
		document: g.document,
		localStorage: g.localStorage,
		navigator: g.navigator,
		window: g.window,
	};
	const param = () => ({
		linearRampToValueAtTime: () => undefined,
		setValueAtTime: () => undefined,
		value: 1,
	});
	class FakeAudio {
		currentTime = 0;
		destination = {};
		state = "running";
		createDynamicsCompressor() {
			return {
				attack: param(),
				connect: () => undefined,
				knee: param(),
				ratio: param(),
				release: param(),
				threshold: param(),
			};
		}
		createGain() {
			return {
				connect: () => undefined,
				disconnect: () => undefined,
				gain: param(),
			};
		}
		createBufferSource() {
			const entry = { loop: false, stoppedAt: null as number | null };
			return {
				connect: () => undefined,
				set loop(value: boolean) {
					entry.loop = value;
				},
				start: (at?: number) => {
					startedAt.push(at);
					started.push(entry);
				},
				stop: (at: number) => {
					entry.stoppedAt = at;
				},
			};
		}
		decodeAudioData() {
			return Promise.resolve({});
		}
	}
	const doc = {
		addEventListener: (type: string, listener: () => void) => {
			if (type === "visibilitychange") {
				onVisibility = listener;
			}
		},
		documentElement: { dataset: {} },
		hidden: false,
	};
	const activation = { hasBeenActive: true };

	const set = (name: string, value: unknown) =>
		Object.defineProperty(globalThis, name, {
			configurable: true,
			value,
			writable: true,
		});

	beforeEach(() => {
		started.length = 0;
		startedAt.length = 0;
		choice = null;
		doc.hidden = false;
		activation.hasBeenActive = true;
		set("window", {
			addEventListener: () => undefined,
			AudioContext: FakeAudio,
			removeEventListener: () => undefined,
		});
		set("document", doc);
		set("navigator", { userActivation: activation });
		set("localStorage", {
			getItem: () => choice,
			setItem: (_key: string, value: string) => {
				choice = value;
			},
		});
		globalThis.fetch = (() =>
			Promise.resolve(
				new Response(new Uint8Array([1]))
			)) as unknown as typeof fetch;
	});
	afterEach(() => {
		for (const [name, value] of Object.entries(kept)) {
			set(name, value);
		}
	});

	const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

	test("plays after a click, and stops when asked", async () => {
		const { playTf2Sound } = await import("./tf2-sound-player");
		const end = playTf2Sound("crate-shuffle", { loop: true });
		await settle();
		expect(started).toEqual([{ loop: true, stoppedAt: null }]);
		end();
		expect(started[0]?.stoppedAt).toBeGreaterThan(0);
	});

	test("a sound stopped before it loaded never starts", async () => {
		const { playTf2Sound } = await import("./tf2-sound-player");
		playTf2Sound("crowd-cheer")();
		await settle();
		expect(started).toEqual([]);
	});

	test("silent when muted, in a hidden tab and before any click", async () => {
		const { playTf2Sound } = await import("./tf2-sound-player");
		choice = "off";
		playTf2Sound("coins");
		choice = null;
		doc.hidden = true;
		playTf2Sound("coins");
		doc.hidden = false;
		activation.hasBeenActive = false;
		playTf2Sound("coins");
		await settle();
		expect(started).toEqual([]);
	});

	test("hiding the tab or turning sounds off stops what plays", async () => {
		const { playTf2Sound } = await import("./tf2-sound-player");
		const { setSfxMuted } = await import("./sfx-mute");
		playTf2Sound("crate-shuffle", { loop: true });
		await settle();
		doc.hidden = true;
		onVisibility?.();
		expect(started[0]?.stoppedAt).toBeGreaterThan(0);
		doc.hidden = false;
		playTf2Sound("crate-shuffle", { loop: true });
		await settle();
		expect(started[1]?.stoppedAt).toBeNull();
		setSfxMuted(true);
		expect(started[1]?.stoppedAt).toBeGreaterThan(0);
	});

	test("a sound of a beat starts at its moment, or not at all", async () => {
		const { playTf2SoundIn } = await import("./tf2-sound-player");
		playTf2SoundIn("build", 250);
		await settle();
		expect(startedAt).toEqual([0.25]);
		playTf2SoundIn("build", -20);
		choice = "off";
		playTf2SoundIn("build", 250);
		await settle();
		expect(startedAt).toHaveLength(1);
	});
});
