// Keeps a member's draft on the server while they work (#1783): one request at
// a time, the newest look last, tried again while the server cannot be
// reached. Plain code with its requests handed in, so it can be tested.
import type { ThemeLook } from "@hype/contracts/theme-look";

export interface DraftBody {
	look: ThemeLook;
	name: string;
}

/** What the member reads next to the name. */
export type DraftState = "failed" | "kept" | "refused" | "waiting";

export interface DraftPort<Design extends { id: string }> {
	/** The first request of a new design. `last`: the page is closing. */
	create: (body: DraftBody, last: boolean) => Promise<Design>;
	keep: (id: string, body: DraftBody, last: boolean) => Promise<Design>;
	/** The server's answer, after each request. */
	onKept: (design: Design) => void;
	/** The server says no: it is not sent again until the next change. */
	onRefused: (error: unknown) => void;
	onState: (state: DraftState) => void;
	/** Whether trying again can help. */
	retry: (error: unknown) => boolean;
}

export const KEEP_AFTER_MS = 1000;
export const RETRY_AFTER_MS = 4000;

export class DraftKeeper<Design extends { id: string }> {
	private closed: boolean;
	/** What a new design was first sent as, until the server answers. */
	private first: DraftBody | null = null;
	private id: string | null;
	private next: DraftBody | null = null;
	private readonly port: DraftPort<Design>;
	private sending: Promise<void> | null = null;
	private timer: ReturnType<typeof setTimeout> | undefined;

	constructor(id: string | null, port: DraftPort<Design>) {
		this.closed = false;
		this.id = id;
		this.port = port;
	}

	/** The member changed something. */
	change(body: DraftBody): void {
		// A page brought back from the browser's memory is open again.
		this.closed = false;
		this.next = body;
		this.port.onState("waiting");
		this.arm(KEEP_AFTER_MS);
	}

	/** Sends what is left at once: the design or the page is being closed. */
	close(): void {
		this.closed = true;
		clearTimeout(this.timer);
		this.run();
	}

	/**
	 * Stops keeping and waits for the request under way, for a save that sends
	 * the whole look itself. Answers the design's id, null while it has none.
	 */
	async settle(): Promise<string | null> {
		clearTimeout(this.timer);
		this.next = null;
		await this.sending;
		// The request under way may have failed and put its draft back.
		clearTimeout(this.timer);
		this.next = null;
		return this.id;
	}

	/** The design got its id from another request. */
	named(id: string): void {
		this.id = id;
	}

	/**
	 * Makes the design. When the answer got lost, the server may have made it:
	 * the next try sends the same first body again, which the server answers
	 * with that design. Another body would make a second one.
	 */
	async make(body: DraftBody, last = false): Promise<Design> {
		const first = this.first ?? body;
		this.first = first;
		try {
			const design = await this.port.create(first, last);
			this.first = null;
			this.id = design.id;
			return design;
		} catch (error) {
			if (!this.port.retry(error)) {
				this.first = null;
			}
			throw error;
		}
	}

	private arm(ms: number): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.run(), ms);
	}

	private run(): void {
		if (this.sending || !this.next) {
			return;
		}
		const body = this.next;
		this.next = null;
		this.sending = this.send(body).then((wait) => {
			this.sending = null;
			if (!this.next) {
				return;
			}
			if (this.closed) {
				this.run();
			} else {
				this.arm(wait);
			}
		});
	}

	/** One request. Answers how long to wait before the next one. */
	private async send(body: DraftBody): Promise<number> {
		const last = this.closed;
		try {
			const before = this.first;
			const design = this.id
				? await this.port.keep(this.id, body, last)
				: await this.make(body, last);
			if (before && before !== body) {
				// The server has the first look now: the newest one follows.
				this.next ??= body;
			}
			this.port.onKept(design);
			this.port.onState(this.next ? "waiting" : "kept");
			return KEEP_AFTER_MS;
		} catch (error) {
			const again = this.port.retry(error);
			this.port.onState(again ? "failed" : "refused");
			if (!again) {
				this.port.onRefused(error);
			} else if (!last) {
				this.next ??= body;
			}
			return RETRY_AFTER_MS;
		}
	}
}
