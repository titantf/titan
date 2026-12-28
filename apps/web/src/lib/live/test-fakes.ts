/**
 * Fakes of the browser objects the live layer uses (EventSource, Web Locks,
 * BroadcastChannel, timers), for its bun tests only. Nothing in the app
 * imports this file.
 */
import type { LiveStreamEvents } from "@hype/contracts/live";

import type { EventSourceLike, LiveClock } from "./connection";
import type { LockManagerLike } from "./leader";
import type { LiveRelayMessage, RelayChannel } from "./relay";

/** An EventSource the test drives: `emit` events, `fail` the connection. */
export class FakeEventSource implements EventSourceLike {
	closed = false;
	readyState = 0;
	readonly url: string;
	private readonly listeners = new Map<string, ((event: Event) => void)[]>();

	constructor(url: string) {
		this.url = url;
	}

	addEventListener(type: string, listener: (event: Event) => void): void {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}

	close(): void {
		this.closed = true;
		this.readyState = 2;
	}

	emit<K extends keyof LiveStreamEvents>(
		name: K,
		data: LiveStreamEvents[K] | string,
		id = ""
	): void {
		this.readyState = 1;
		const event = new MessageEvent(name, {
			data: typeof data === "string" ? data : JSON.stringify(data),
			lastEventId: id,
		});
		for (const listener of this.listeners.get(name) ?? []) {
			listener(event);
		}
	}

	/** A dropped connection; with `gaveUp` the browser will not retry (HTTP error). */
	fail(gaveUp = false): void {
		this.readyState = gaveUp ? 2 : 0;
		for (const listener of this.listeners.get("error") ?? []) {
			listener(new Event("error"));
		}
	}
}

/** Opens FakeEventSources and keeps them for the test to drive. */
export function fakeStreams() {
	const opened: FakeEventSource[] = [];
	return {
		latest(): FakeEventSource {
			const source = opened.at(-1);
			if (!source) {
				throw new Error("no stream opened");
			}
			return source;
		},
		open: (url: string) => {
			const source = new FakeEventSource(url);
			opened.push(source);
			return source;
		},
		opened,
	};
}

/** Timers that run only when the test advances time; `random` is fixed. */
export function fakeClock(random = 0.5) {
	let now = 0;
	let nextId = 1;
	const timers = new Map<number, { at: number; run: () => void }>();
	const clock: LiveClock = {
		clearTimeout(id) {
			timers.delete(id as unknown as number);
		},
		now: () => now,
		random: () => random,
		setTimeout(run, ms) {
			const id = nextId;
			nextId += 1;
			timers.set(id, { at: now + ms, run });
			return id as unknown as ReturnType<typeof setTimeout>;
		},
	};
	return {
		/** Run every timer due within `ms` from now, in order. */
		advance(ms: number) {
			const until = now + ms;
			for (;;) {
				const [due] = [...timers.entries()]
					.filter(([, t]) => t.at <= until)
					.sort((a, b) => a[1].at - b[1].at);
				if (!due) {
					break;
				}
				const [id, timer] = due;
				timers.delete(id);
				now = Math.max(now, timer.at);
				timer.run();
			}
			now = until;
		},
		clock,
		pending: () => [...timers.values()].map((t) => t.at - now),
		/** The device sleeps: time goes on and no timer runs. */
		sleep(ms: number) {
			now += ms;
		},
	};
}

/** Web Locks for tabs of one fake browser: one holder, the rest queue. */
export function fakeLocks() {
	interface Waiter {
		callback: () => Promise<void>;
		reject: (error: unknown) => void;
		resolve: (value: unknown) => void;
	}
	const queue: Waiter[] = [];
	let holder: Waiter | null = null;

	function grant(waiter: Waiter) {
		holder = waiter;
		waiter
			.callback()
			.then(waiter.resolve, waiter.reject)
			.finally(() => {
				// A stolen lock is not this tab's to pass on.
				if (holder === waiter) {
					grantNext();
				}
			});
	}

	function grantNext() {
		holder = null;
		const next = queue.shift();
		if (next) {
			grant(next);
		}
	}

	const locks: LockManagerLike = {
		request(_name, { signal, steal }, callback) {
			return new Promise((resolve, reject) => {
				const waiter = { callback, reject, resolve };
				if (steal) {
					holder?.reject(new DOMException("stolen", "AbortError"));
					grant(waiter);
					return;
				}
				signal?.addEventListener("abort", () => {
					const at = queue.indexOf(waiter);
					if (at >= 0) {
						queue.splice(at, 1);
						reject(new DOMException("aborted", "AbortError"));
					}
				});
				queue.push(waiter);
				if (!holder) {
					grantNext();
				}
			});
		},
	};
	return { locks, waiting: () => queue.length };
}

/** BroadcastChannels of one fake browser: a message reaches every other channel. */
export function fakeChannels() {
	const channels = new Set<FakeChannel>();
	class FakeChannel implements RelayChannel {
		private readonly listeners: ((event: MessageEvent) => void)[] = [];
		/** The messages of a tab that the browser put to sleep. */
		private waiting: unknown[] | null = null;

		constructor() {
			channels.add(this);
		}

		addEventListener(
			_type: "message",
			listener: (event: MessageEvent) => void
		): void {
			this.listeners.push(listener);
		}

		close(): void {
			channels.delete(this);
		}

		sleep(): void {
			this.waiting = [];
		}

		wake(): void {
			const messages = this.waiting ?? [];
			this.waiting = null;
			for (const message of messages) {
				this.deliver(message);
			}
		}

		deliver(message: unknown): void {
			if (this.waiting) {
				this.waiting.push(message);
				return;
			}
			for (const listener of this.listeners) {
				listener(new MessageEvent("message", { data: message }));
			}
		}

		postMessage(message: LiveRelayMessage): void {
			// Structured clone, like the real channel.
			const copy: unknown = structuredClone(message);
			for (const channel of channels) {
				if (channel !== this) {
					channel.deliver(copy);
				}
			}
		}
	}
	return { create: () => new FakeChannel(), open: () => channels.size };
}

/** Let queued promise callbacks run (lock grants are asynchronous). */
export const flush = () =>
	new Promise<void>((resolve) => setTimeout(resolve, 0));
