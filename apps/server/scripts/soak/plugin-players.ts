// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: mirrors titan-api's lane functions one to one
// biome-ignore-all lint/suspicious/noNestedPromises: fire-and-forget HTTP calls with their own handlers, like ripext callbacks
// biome-ignore-all lint/suspicious/noUnnecessaryConditions: flags flip across awaits and timer callbacks
// The connected players of one plugin model: sessions, snapshots and the
// `players:revs` poll that refetches the sections whose rev is newer.
import type { BoxStats, PluginBox } from "./plugin";
import type { PluginHttp } from "./plugin-http";

interface Player {
	etag: string | null;
	revs: Record<string, string>;
	sessionId: string;
	snapshotInFlight: boolean;
}

/* ------------------------------ snapshots/revs --------------------------- */

export class PluginPlayers {
	readonly players = new Map<string, Player>();
	private revsInFlight = false;

	private readonly box: PluginBox;
	private readonly http: PluginHttp;
	private readonly opts: PluginBox["opts"];
	private readonly stats: BoxStats;

	constructor(box: PluginBox, http: PluginHttp) {
		this.box = box;
		this.http = http;
		this.opts = box.opts;
		this.stats = box.stats;
	}

	applyRevs(steamId: string, sections: Record<string, string>) {
		const p = this.players.get(steamId);
		if (!p) {
			return;
		}
		const wanted: string[] = [];
		for (const [s, rev] of Object.entries(sections)) {
			if (rev > (p.revs[s] ?? "")) {
				wanted.push(s);
			}
		}
		if (wanted.length > 0) {
			this.fetchSnapshot(steamId, wanted.join(",")).catch(() => undefined);
		}
	}

	async fetchSnapshot(steamId: string, sections: string) {
		const p = this.players.get(steamId);
		if (!p || p.snapshotInFlight || this.box.state === "Misconfigured") {
			return;
		}
		p.snapshotInFlight = true;
		this.stats.snapshotFetches += 1;
		const why = sections || "(full)";
		this.stats.snapshotSections[why] =
			(this.stats.snapshotSections[why] ?? 0) + 1;
		try {
			const headers: Record<string, string> = {};
			if (!sections && p.etag) {
				headers["if-none-match"] = p.etag;
			}
			const q = sections ? `?sections=${sections}` : "";
			const res = await this.http.request(
				"snapshot",
				"GET",
				`/players/${steamId}/snapshot${q}`,
				undefined,
				headers
			);
			if (res.status === 304) {
				this.stats.snapshot304 += 1;
				return;
			}
			const text = await res.text();
			if (res.status !== 200) {
				return;
			}
			const body = JSON.parse(text) as { revs?: Record<string, string> };
			if (!sections) {
				p.etag = res.headers.get("etag");
			}
			for (const [s, rev] of Object.entries(body.revs ?? {})) {
				if (rev > (p.revs[s] ?? "")) {
					p.revs[s] = rev;
				}
			}
		} finally {
			p.snapshotInFlight = false;
		}
	}

	/** Players_RefreshAllSpread: each connected player at a random moment within `spread` s. */
	refreshAllSpread(spread: number) {
		for (const steamId of this.players.keys()) {
			const delay = Math.floor(this.opts.rand() * (spread + 1)) * 1000;
			setTimeout(
				() => {
					if (!this.box.stopped && this.box.state === "Online") {
						this.fetchSnapshot(steamId, "").catch(() => undefined);
					}
				},
				Math.round(delay / this.opts.speed)
			);
		}
	}

	pollRevs() {
		if (this.revsInFlight || this.players.size === 0) {
			return;
		}
		this.revsInFlight = true;
		this.http
			.request("revs", "POST", "/players:revs", {
				steamIds: [...this.players.keys()].slice(0, 101),
			})
			.then(async (res) => {
				if (res.status !== 200) {
					await res.text().catch(() => "");
					return;
				}
				const body = (await res.json()) as {
					revs?: Record<string, Record<string, string>>;
				};
				for (const [steamId, sections] of Object.entries(body.revs ?? {})) {
					this.applyRevs(steamId, sections);
				}
			})
			.catch(() => undefined)
			.finally(() => {
				this.revsInFlight = false;
			});
	}
}
