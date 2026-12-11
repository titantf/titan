"use client";

import type {
	FlairItem,
	FlairKind,
	FlairLoadout,
} from "@hype/contracts/flair-catalog";
import {
	cleanLoadout,
	FLAIR,
	findFlairItem,
	flairOfKind,
} from "@hype/contracts/flair-catalog";
import { flairListedFor, publicListing } from "@hype/contracts/flair-listing";
import { qualityColor } from "@hype/contracts/items";
import { useState } from "react";

import { PlayerAvatar } from "@/components/flair/player-avatar";
import rack from "./loadout-rack.module.css";
import styles from "./loadout-scene.module.css";
import {
	MercSvg,
	MirrorArt,
	PedestalArt,
	RackItem,
	RoomArt,
	useWearerId,
} from "./loadout-scene-parts";

/** The three kinds the dressing room tries on. */
type Slot = Extract<FlairKind, "hat" | "frame" | "backdrop">;

const SLOTS: readonly Slot[] = ["hat", "frame", "backdrop"];

const SLOT_LABEL: Record<Slot, string> = {
	backdrop: "Backdrop",
	frame: "Frame",
	hat: "Hat",
};

/**
 * The scene shows what anyone may see listed, by the one listing rule
 * (@hype/contracts/flair-listing) with no player behind it: season rewards
 * and birthday hats of years still to come stay off the rack and out of the
 * shuffle.
 */
const onRack = (item: FlairItem | undefined, kind: Slot): item is FlairItem =>
	item?.kind === kind && flairListedFor(item, publicListing(Date.now()));

/**
 * Real catalogue items by id. An id that leaves the catalogue (or changes
 * kind) drops out; a shelf left empty falls back to the first items of its
 * kind, so the scene never breaks when the catalogue changes.
 */
function shelf(kind: Slot, ids: readonly string[], size: number): FlairItem[] {
	const found = ids
		.map((id) => findFlairItem(id))
		.filter((i) => onRack(i, kind));
	return found.length > 0
		? found
		: flairOfKind(kind)
				.filter((i) => onRack(i, kind))
				.slice(0, size);
}

const HATS = shelf(
	"hat",
	[
		"hat-beanie",
		"hat-top-hat",
		"hat-ushanka",
		"hat-fez",
		"hat-propeller",
		"hat-wizard",
		"hat-bearskin",
		"hat-horned-helm",
		"hat-cone",
		"hat-witch",
		"hat-crown",
		"hat-halo",
	],
	12
);

const SHELVES: readonly { items: FlairItem[]; label: string; slot: Slot }[] = [
	{
		items: shelf(
			"frame",
			["frame-ring", "frame-laurel", "frame-ember", "frame-spectrum"],
			4
		),
		label: "Frames",
		slot: "frame",
	},
	{
		items: shelf(
			"backdrop",
			["backdrop-night", "backdrop-rivals", "backdrop-flames", "backdrop-hex"],
			4
		),
		label: "Backdrops",
		slot: "backdrop",
	},
];

const ON_SHOW = HATS.length + SHELVES.reduce((n, s) => n + s.items.length, 0);

/** What the figure wears when the curtain opens (unknown ids are dropped). */
const START: FlairLoadout = cleanLoadout({
	backdrop: "backdrop-rivals",
	hat: "hat-beanie",
});

const MERCS = [
	{ id: "soldier", name: "Soldier" },
	{ id: "scout", name: "Scout" },
	{ id: "heavy", name: "Heavy" },
	{ id: "pyro", name: "Pyro" },
	{ id: "demoman", name: "Demoman" },
	{ id: "engineer", name: "Engineer" },
	{ id: "medic", name: "Medic" },
	{ id: "sniper", name: "Sniper" },
	{ id: "spy", name: "Spy" },
] as const;

/* --------------------------------- copy ---------------------------------- */

const OPENING = "Try anything on. The mirror keeps no receipts.";

const LINES: Record<Slot, { off: string; on: readonly string[] }> = {
	backdrop: {
		off: "Plain wall. Very honest.",
		on: [
			"New sky. Same problems.",
			"The background finally agrees with you.",
			"Scenery is half the outfit.",
		],
	},
	frame: {
		off: "Unframed. Free range.",
		on: [
			"Framed, like evidence.",
			"Now you look hung in a gallery.",
			"A ring around you, for legal reasons.",
		],
	},
	hat: {
		off: "Bareheaded. Bold.",
		on: [
			"It fits. Nobody asked how.",
			"Hat first. Personality later.",
			"Ten percent more menacing. We measured.",
			"The head was always the weak point.",
		],
	},
};

/** The deadpan line for putting `item` on (or taking the slot off). */
function lineFor(slot: Slot, item: FlairItem | undefined): string {
	const lines = LINES[slot];
	if (!item) {
		return lines.off;
	}
	let hash = 0;
	for (const ch of item.id) {
		hash = (hash * 31 + ch.charCodeAt(0)) % 997;
	}
	return lines.on[hash % lines.on.length] ?? lines.off;
}

/** "A", "A and B", "A, B and C". */
function listJoin(names: readonly string[]): string {
	if (names.length < 2) {
		return names[0] ?? "";
	}
	return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/* --------------------------------- state --------------------------------- */

/** The loadout with one slot changed (`undefined` takes it off). */
function swap(
	look: FlairLoadout,
	slot: Slot,
	id: string | undefined
): FlairLoadout {
	const next: FlairLoadout = {};
	for (const s of SLOTS) {
		const value = s === slot ? id : look[s];
		if (value) {
			next[s] = value;
		}
	}
	return next;
}

/** What "Surprise me" picks from: the kind's rack items, other than the worn one. */
export const surprisePool = (
	kind: Slot,
	wornId: string | undefined
): FlairItem[] =>
	flairOfKind(kind).filter((i) => i.id !== wornId && onRack(i, kind));

/** Any item of the kind from the catalogue's rack items, other than the worn one. */
function anyOther(
	kind: Slot,
	wornId: string | undefined
): FlairItem | undefined {
	const pool = surprisePool(kind, wornId);
	return pool[Math.floor(Math.random() * pool.length)];
}

const worn = (look: FlairLoadout, slot: Slot): FlairItem | undefined => {
	const id = look[slot];
	return id ? findFlairItem(id) : undefined;
};

/**
 * The Loadout chapter's scene: a backstage dressing room at night. A merc
 * stands on a pedestal in front of a bulb-lit mirror and tries on real titan
 * cosmetics from the rack, drawn by the same components as the site. One
 * item per kind; tap again to take it off. "Surprise me" raids the whole
 * catalogue, not just the rack.
 */
export function LoadoutScene() {
	const wearer = useWearerId();
	const [look, setLook] = useState<FlairLoadout>(START);
	const [line, setLine] = useState(OPENING);
	const [merc, setMerc] = useState(0);
	const who = MERCS[merc] ?? MERCS[0];

	const wear = (item: FlairItem) => {
		const slot = SLOTS.find((s) => s === item.kind);
		if (!slot) {
			return;
		}
		const on = look[slot] !== item.id;
		setLook(swap(look, slot, on ? item.id : undefined));
		setLine(lineFor(slot, on ? item : undefined));
	};

	const surprise = () => {
		const picks = SLOTS.map((s) => anyOther(s, look[s]));
		let next: FlairLoadout = {};
		for (const item of picks) {
			const slot = SLOTS.find((s) => s === item?.kind);
			if (item && slot) {
				next = swap(next, slot, item.id);
			}
		}
		const names = picks.flatMap((i) => (i ? [i.name] : []));
		setLook(next);
		setLine(
			names.length > 0
				? `The rack picked ${listJoin(names)}. You live with it.`
				: "The rack shrugged. Nothing fits today."
		);
	};

	const nextMerc = () => {
		const n = (merc + 1) % MERCS.length;
		setMerc(n);
		setLine(`${(MERCS[n] ?? MERCS[0]).name} steps in. Same hats, new head.`);
	};

	return (
		<div className={styles.root}>
			<RoomArt className={styles.room} />
			<div className={styles.layout}>
				<div className={styles.stage}>
					<div className={styles.spot}>
						<MirrorArt className={styles.mirror} />
						<span aria-hidden="true" className={styles.beam} />
						<div
							aria-hidden="true"
							className={styles.model}
							key={`${who.id}|${look.hat ?? ""}|${look.frame ?? ""}|${look.backdrop ?? ""}`}
						>
							<span className={styles.base}>
								<PlayerAvatar context="profile" flair={look} steamId={wearer}>
									<span className={styles.avatar}>
										<MercSvg merc={who.id} />
									</span>
								</PlayerAvatar>
							</span>
						</div>
						<PedestalArt className={styles.pedestal} />
					</div>

					<div className={styles.tag}>
						<p className={styles.tagHead}>
							<span>Now wearing</span>
							<span>{who.name}</span>
						</p>
						<ul className={styles.worn}>
							{SLOTS.map((slot) => {
								const item = worn(look, slot);
								return (
									<li className={styles.row} key={slot}>
										<span className={styles.slotName}>{SLOT_LABEL[slot]}</span>
										{item ? (
											<>
												<span
													aria-hidden="true"
													className={styles.dot}
													style={{
														backgroundColor: qualityColor(item.quality),
													}}
												/>
												<span className={styles.itemName}>{item.name}</span>
												<span className={styles.sr}>, {item.quality}</span>
											</>
										) : (
											<span className={styles.none}>Nothing</span>
										)}
									</li>
								);
							})}
						</ul>
						<p aria-live="polite" className={styles.quip} role="status">
							{line}
						</p>
					</div>
				</div>

				<div className={rack.rack}>
					<div className={rack.rackHead}>
						<p className={rack.rackTitle}>The rack</p>
						<p className={rack.count}>
							{ON_SHOW} of {FLAIR.length} items on show
						</p>
					</div>

					<fieldset className={rack.group}>
						<legend className={styles.sr}>Hats</legend>
						<div className={rack.hats}>
							{HATS.map((item) => (
								<RackItem
									item={item}
									key={item.id}
									onWear={wear}
									worn={look.hat === item.id}
								/>
							))}
						</div>
					</fieldset>

					<div className={rack.shelves}>
						{SHELVES.map((s) => (
							<fieldset className={rack.group} key={s.slot}>
								<legend className={styles.sr}>{s.label}</legend>
								<span aria-hidden="true" className={rack.shelfLabel}>
									{s.label}
								</span>
								<div className={rack.chips}>
									{s.items.map((item) => (
										<RackItem
											item={item}
											key={item.id}
											onWear={wear}
											worn={look[s.slot] === item.id}
										/>
									))}
								</div>
							</fieldset>
						))}
					</div>

					<div className={styles.actions}>
						<button
							className={styles.button}
							data-tone="gold"
							onClick={surprise}
							type="button"
						>
							Surprise me
						</button>
						<button
							className={styles.button}
							data-tone="quiet"
							onClick={nextMerc}
							type="button"
						>
							Next merc
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
