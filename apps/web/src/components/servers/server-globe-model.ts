import type { GlobePin } from "@/components/maps/globe-map";
import { countLabel } from "@/lib/format";

import type { Place } from "./browser-model";

/**
 * The server lobby's globe: one pin per server location. A pin is bigger the
 * more players are there right now (empty places keep a small dot), beats
 * when anyone is playing, and carries your ping once it is measured, else the
 * player count.
 */
export function placePins(places: readonly Place[]): GlobePin[] {
	const most = Math.max(1, ...places.map((p) => p.players));
	return places.map((p) => {
		const ms = p.ping.state === "ok" ? p.ping.ms : null;
		const facts = [
			countLabel(p.servers, "server"),
			p.players > 0 ? `${p.players} playing` : "nobody playing",
			ms === null ? null : `${ms} ms from you`,
		].filter(Boolean);
		let note: string | undefined;
		if (ms !== null) {
			note = `${ms} ms`;
		} else if (p.players > 0) {
			note = String(p.players);
		}
		return {
			id: p.code,
			label: `${p.location.label}: ${facts.join(", ")}`,
			lat: p.location.lat,
			lng: p.location.lng,
			note,
			size: p.players > 0 ? 0.35 + 0.65 * (p.players / most) : 0.15,
			tone: p.players > 0 ? "live" : "idle",
		};
	});
}

/** Where the globe faces first: the place nearest you (best ping), else the busiest. */
export function globeCenter(places: readonly Place[]): [number, number] {
	const timed = places.filter((p) => p.ping.state === "ok");
	const pick =
		timed.sort((a, b) =>
			a.ping.state === "ok" && b.ping.state === "ok" ? a.ping.ms - b.ping.ms : 0
		)[0] ?? places.toSorted((a, b) => b.players - a.players)[0];
	return pick ? [pick.location.lng, pick.location.lat] : [100, 15];
}
