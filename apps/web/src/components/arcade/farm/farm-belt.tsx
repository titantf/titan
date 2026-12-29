"use client";

/**
 * Titan Farm toolbelt, bottom of the screen. The big tool in the middle does
 * what the picked bed needs now: plant (opens the seed bag), water (with 1,
 * 10 or all the drips) or harvest. Over it the row of beds (farm-beds.tsx),
 * around it: the seed bag, the Seed Shop crate,
 * the mailbox (friends) and the calendar (daily check-in). The seed bag is
 * the inventory: one packet per crop with its count; picking one plants it.
 */
import "./farm-belt.css";

import { NEWS_TODO } from "@hype/contracts/whats-new";
import { XIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Num } from "@/components/core/num";
import { RowCount } from "@/components/site/nav-row";
import { TodoMark } from "@/components/site/section-count";
import { formatNumber } from "@/lib/format";
import { BucketArt, PacketArt } from "./farm-art-items";
import { Tf2ItemArt } from "./farm-art-tf2";

export type FarmWaterAmount = 1 | 10 | "all";
export type FarmPanel = "shop" | "friends" | "daily" | "land" | "idle";
export type FarmPending = "watering" | "harvesting" | "planting" | null;

export interface FarmBeltSeed {
	count: number;
	id: string;
	name: string;
	/** What it takes, for example "60 drips to harvest". */
	note: string;
}

const AMOUNTS: readonly {
	label: string;
	spoken: string;
	value: FarmWaterAmount;
}[] = [
	{ label: "1", spoken: "1 drip", value: 1 },
	{ label: "10", spoken: "10 drips", value: 10 },
	{ label: "All", spoken: "All drips", value: "all" },
];

const canPour = (amount: FarmWaterAmount, drips: number): boolean =>
	amount === "all" ? drips >= 1 : drips >= amount;

function packetNote(seed: FarmBeltSeed, pendingId: string | null): string {
	if (seed.count < 1) {
		return "Buy in the shop";
	}
	return pendingId === seed.id ? "Planting" : seed.note;
}

function beltMode(
	hasCrop: boolean,
	canHarvest: boolean
): "plant" | "harvest" | "water" {
	if (!hasCrop) {
		return "plant";
	}
	return canHarvest ? "harvest" : "water";
}

function Slot({
	label,
	count,
	waits,
	onClick,
	children,
	expanded,
}: {
	label: string;
	count?: string;
	/** Why this tool is marked: something waits behind it (#1869). */
	waits?: string;
	onClick: () => void;
	children: ReactNode;
	expanded?: boolean;
}) {
	return (
		<button
			aria-expanded={expanded}
			aria-haspopup="dialog"
			className="tf-slot"
			onClick={onClick}
			type="button"
		>
			<span aria-hidden="true" className="tf-slot-art">
				{children}
			</span>
			<span className="tf-slot-label">{label}</span>
			{count ? (
				<span className="tf-slot-count tabular-nums">{count}</span>
			) : null}
			{waits ? (
				<RowCount claim className="tf-mark" count={0} why={[waits]} />
			) : null}
		</button>
	);
}

/** The seed bag, open above the belt: one packet per crop. */
function SeedPouch({
	seeds,
	canPlant,
	pendingId,
	onPlant,
	onShop,
	onClose,
}: {
	seeds: readonly FarmBeltSeed[];
	canPlant: boolean;
	pendingId: string | null;
	onPlant: (id: string) => void;
	onShop: () => void;
	onClose: () => void;
}) {
	const title = useId();
	const first = useRef<HTMLButtonElement>(null);
	// Focus goes in on the first packet, once, and back to the button that
	// opened the bag when the bag takes it away.
	useEffect(() => {
		const opener = document.activeElement;
		first.current?.focus();
		return () => {
			if (
				document.activeElement === document.body &&
				opener instanceof HTMLElement
			) {
				opener.focus({ preventScroll: true });
			}
		};
	}, []);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				onClose();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);
	return (
		<div aria-labelledby={title} className="tf-pouch" role="dialog">
			<div className="tf-pouch-head">
				<p className="font-display font-extrabold uppercase" id={title}>
					Seed bag
				</p>
				<p className="tf-hud-soft">
					{canPlant
						? "Pick a seed to plant it."
						: "This bed is in use. Pick an empty bed to plant a seed."}
				</p>
				<button
					aria-label="Close the seed bag"
					className="tf-pouch-close"
					onClick={onClose}
					type="button"
				>
					<XIcon className="size-4" />
				</button>
			</div>
			<ul className="tf-pouch-grid">
				{seeds.map((seed, i) => {
					const empty = seed.count < 1;
					const busy = pendingId !== null;
					return (
						<li key={seed.id}>
							<button
								aria-disabled={!empty && (!canPlant || busy)}
								className="tf-packet"
								data-empty={empty ? "" : undefined}
								onClick={() => {
									if (empty) {
										onShop();
									} else if (canPlant && !busy) {
										onPlant(seed.id);
									}
								}}
								ref={i === 0 ? first : undefined}
								type="button"
							>
								<PacketArt className="tf-packet-art" id={seed.id} />
								<span className="tf-packet-count tabular-nums">
									x<Num value={seed.count} />
								</span>
								<span className="tf-packet-name">{seed.name}</span>
								<span className="tf-packet-note">
									{packetNote(seed, pendingId)}
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</div>
	);
}

export function FarmBelt({
	beds,
	hasCrop,
	canHarvest,
	drips,
	pending,
	seeds,
	pendingSeed,
	friendsToday,
	friendsPerDay,
	checkedIn,
	onWater,
	onHarvest,
	onPlant,
	onOpen,
}: {
	/** The row of beds, over the belt. */
	beds: ReactNode;
	/** Whether something grows in the picked bed. */
	hasCrop: boolean;
	canHarvest: boolean;
	drips: number;
	pending: FarmPending;
	seeds: readonly FarmBeltSeed[];
	pendingSeed: string | null;
	friendsToday: number;
	friendsPerDay: number;
	checkedIn: boolean;
	onWater: (amount: FarmWaterAmount) => void;
	onHarvest: () => void;
	onPlant: (id: string) => void;
	onOpen: (panel: FarmPanel) => void;
}) {
	const group = useId();
	const [chosen, setChosen] = useState<FarmWaterAmount>(10);
	const [pouch, setPouch] = useState(false);
	const busy = pending !== null;
	const amount: FarmWaterAmount = canPour(chosen, drips) ? chosen : "all";
	const picked = AMOUNTS.find((a) => a.value === amount) ?? AMOUNTS[0];
	const held = seeds.reduce((sum, seed) => sum + seed.count, 0);
	const mode = beltMode(hasCrop, canHarvest);
	const dry = drips < 1;
	const blocked = busy || (mode === "water" && dry);

	const act = () => {
		if (blocked) {
			return;
		}
		if (mode === "plant") {
			setPouch((open) => !open);
		} else if (mode === "harvest") {
			onHarvest();
		} else {
			onWater(amount);
		}
	};

	let word = "Water";
	let sub = dry ? "Tank is empty" : (picked?.spoken ?? "");
	let art = <BucketArt className="size-full" />;
	if (mode === "plant") {
		word = "Plant";
		sub = held > 0 ? "Pick a seed" : "No seeds yet";
		art = <Tf2ItemArt className="size-full" item="plant" />;
	} else if (mode === "harvest") {
		word = "Harvest";
		sub = "It is ready";
		art = <Tf2ItemArt className="size-full" item="harvest" />;
	}

	return (
		<div className="tf-belt-wrap">
			{pouch ? (
				<SeedPouch
					canPlant={!hasCrop}
					onClose={() => setPouch(false)}
					onPlant={(id) => {
						setPouch(false);
						onPlant(id);
					}}
					onShop={() => {
						setPouch(false);
						onOpen("shop");
					}}
					pendingId={pendingSeed}
					seeds={seeds}
				/>
			) : null}
			{beds}
			<nav aria-label="Farm tools" className="tf-belt">
				<div className="tf-belt-side">
					<Slot
						count={formatNumber(held)}
						expanded={pouch}
						label="Seeds"
						onClick={() => setPouch((open) => !open)}
					>
						<Tf2ItemArt className="size-full" item="seeds" />
					</Slot>
					<Slot label="Shop" onClick={() => onOpen("shop")}>
						<Tf2ItemArt className="size-full" item="shop" />
					</Slot>
				</div>
				<div className="tf-belt-main">
					<button
						aria-busy={busy}
						aria-disabled={blocked}
						aria-expanded={mode === "plant" ? pouch : undefined}
						className="tf-act"
						data-mode={mode}
						onClick={act}
						type="button"
					>
						<span aria-hidden="true" className="tf-act-art">
							{art}
						</span>
						<span className="tf-act-words">
							<span className="tf-act-word font-display font-extrabold uppercase">
								{word}
							</span>
							<span className="tf-act-sub">{sub}</span>
						</span>
						{mode === "plant" ? null : (
							<TodoMark
								className="tf-mark"
								kinds={mode === "harvest" ? ["farm-harvest"] : ["farm-water"]}
							/>
						)}
					</button>
					{mode === "water" ? (
						<fieldset className="tf-amounts">
							<legend className="sr-only">Drips to pour each time</legend>
							{AMOUNTS.map((option) => (
								<label className="tf-amount" key={option.label}>
									<input
										checked={option.value === amount}
										className="sr-only"
										disabled={!canPour(option.value, drips)}
										name={group}
										onChange={() => setChosen(option.value)}
										type="radio"
										value={option.label}
									/>
									<span aria-hidden="true">{option.label}</span>
									<span className="sr-only">{option.spoken}</span>
								</label>
							))}
						</fieldset>
					) : null}
				</div>
				<div className="tf-belt-side">
					<Slot
						count={`${formatNumber(friendsToday)}/${formatNumber(friendsPerDay)}`}
						label="Friends"
						onClick={() => onOpen("friends")}
					>
						<Tf2ItemArt className="size-full" item="friends" />
					</Slot>
					<Slot
						label="Daily"
						onClick={() => onOpen("daily")}
						waits={checkedIn ? undefined : NEWS_TODO["farm-check-in"].text}
					>
						<Tf2ItemArt className="size-full" item="daily" />
					</Slot>
				</div>
			</nav>
		</div>
	);
}
