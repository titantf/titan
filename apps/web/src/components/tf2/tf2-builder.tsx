"use client";

// The TF2 builder: pick a class, dress it from every TF2 item or fetch what
// the player has equipped in TF2, give each item its skin, wear and unusual
// effect, paint the cosmetics, pick a taunt, save it to the account and share
// the link. Works signed out:
// the loadout lives in the address, and only saving needs an account. The
// merc stays in view on wide screens while the backpack scrolls beside it,
// in RED or BLU: the team paints leave their own colour on each side.

import type { ClassCatalog, TeamId } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { ClapperboardIcon, LinkIcon, RotateCcwIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRef, useState } from "react";
import { SkeletonOf } from "@/components/site/skullet";
import { TeamToggle } from "@/components/tf2-scene/screen/team-toggle";
import { toast } from "@/lib/toast";

import { Backpack } from "./backpack";
import { SAMPLE_CATALOG } from "./backpack-sample";
import { ClassPicker } from "./class-picker";
import { ItemLookFields } from "./item-look/item-look";
import { KillstreakLine } from "./killstreak-line";
import {
	isCosmeticSlot,
	isWeaponSlot,
	type Kit,
	type KitItem,
	lookOf,
	mercSpec,
	notDrawn,
	type SlotId,
	slotKind,
	slotPick,
	starterKit,
	withLook,
} from "./loadout-kit";
import { filmHref, type LoadoutLink, MAX_LOADOUT_NAME } from "./loadout-link";
import { LoadoutSlots } from "./loadout-slots";
import { loadoutHref, OpenedBy, SaveLoadout } from "./loadouts/save-loadout";
import { useOpenedLoadout } from "./loadouts/use-opened-loadout";
import { MercPoster } from "./merc-poster";
import { PaintRow } from "./paint-row";
import { rememberLoadout } from "./recent-loadouts";
import { FetchLoadout } from "./steam-loadout/fetch-loadout";
import { useSteamLoadout } from "./steam-loadout/use-steam-loadout";
import { useKitCatalog } from "./use-catalog";
import { useTf2Loadout } from "./use-tf2-loadout";

async function copyLink(loadout: LoadoutLink) {
	rememberLoadout(loadout);
	try {
		await navigator.clipboard.writeText(window.location.href);
		toast.success("Link copied. Anyone who opens it sees this merc.");
	} catch {
		toast.error(
			"Your browser didn't let the page copy. Copy the address bar instead."
		);
	}
}

const NAME_ERROR_ID = "tf2-loadout-name-error";

export function Tf2Builder() {
	const { loadout, open, reset, setClass, setHeld, setName, setSlot, setTeam } =
		useTf2Loadout();
	const team = loadout.team ?? "red";
	const opened = useOpenedLoadout(open);
	const steam = useSteamLoadout({ loadout, open, setClass });
	const { catalog, state, taunts } = useKitCatalog(loadout.cls);
	const [opening, setAt] = useState<SlotId>("primary");
	const nameField = useRef<HTMLInputElement>(null);
	// Save was pressed with no name: the field says so until one is typed.
	const [nameMissing, setNameMissing] = useState(false);
	// What the class wears now: its own picks, or what it walked in with.
	const kit = loadout.kit ?? (catalog ? starterKit(catalog, loadout.cls) : {});
	// No taunt slot while no list of taunts is out, unless the link has one.
	const hasTaunts = taunts !== "none" || kit.taunt !== undefined;
	const at = opening === "taunt" && !hasTaunts ? "primary" : opening;
	const spec = mercSpec(
		catalog,
		loadout.cls,
		loadout.kit,
		loadout.held,
		loadout.effect,
		team
	);
	const pick = slotPick(catalog, kit, at);
	// The taunt slot waits for the list of taunts, the others don't.
	const listState = at === "taunt" && state === "ready" ? taunts : state;

	return (
		<div className="space-y-5">
			<ClassPicker at={loadout.cls} onPick={steam.pickClass} />
			<div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
				<div className="space-y-2 self-start lg:sticky lg:top-6">
					<MercPoster name={loadout.name} spec={spec} />
					<TeamToggle
						className="justify-center"
						onChange={setTeam}
						team={team}
					/>
					<NotDrawn catalog={catalog} kit={kit} />
				</div>
				<div className="min-w-0 space-y-5">
					<FetchLoadout
						backTo={loadoutHref(loadout, opened.detail?.slug)}
						cls={loadout.cls}
						steam={steam}
					/>
					<div className="flex flex-wrap items-center gap-2">
						<Input
							aria-describedby={nameMissing ? NAME_ERROR_ID : undefined}
							aria-invalid={nameMissing}
							aria-label="Loadout name"
							className="min-w-0 flex-1 basis-full sm:basis-56"
							maxLength={MAX_LOADOUT_NAME}
							onChange={(event) => {
								setNameMissing(false);
								setName(event.target.value);
							}}
							placeholder="Name this loadout"
							ref={nameField}
							value={loadout.name}
						/>
						{nameMissing ? (
							<p
								className="order-last basis-full font-medium text-destructive text-sm"
								id={NAME_ERROR_ID}
								role="alert"
							>
								Name it first.
							</p>
						) : null}
						<SaveLoadout
							catalog={catalog}
							loadout={loadout}
							onNameMissing={() => {
								setNameMissing(true);
								nameField.current?.focus();
							}}
							opened={opened}
						/>
						<Button
							className="flex-1 sm:flex-none"
							onClick={() => copyLink(loadout)}
							variant="secondary"
						>
							<LinkIcon aria-hidden />
							Copy link
						</Button>
						<Button
							className="flex-1 sm:flex-none"
							nativeButton={false}
							render={
								<Link
									href={filmHref(loadout) as Route}
									onClick={() => rememberLoadout(loadout)}
									prefetch={false}
								/>
							}
							variant="secondary"
						>
							<ClapperboardIcon aria-hidden />
							Film it
						</Button>
						<Button
							className="flex-1 sm:flex-none"
							disabled={!loadout.kit}
							onClick={() => {
								steam.forget();
								reset();
							}}
							variant="secondary"
						>
							<RotateCcwIcon aria-hidden />
							Start over
						</Button>
					</div>
					<OpenedBy loadout={loadout} opened={opened} />
					<LoadoutSlots
						at={at}
						catalog={catalog}
						held={loadout.held}
						kit={kit}
						onOpen={(slot) => {
							setAt(slot);
							if (isWeaponSlot(slot)) {
								setHeld(slot);
							}
						}}
						taunts={hasTaunts}
						team={team}
					/>
					<SkeletonOf
						data={listState === "loading" ? null : catalog}
						error={
							listState === "failed" ? <CatalogFailed slot={at} /> : undefined
						}
						label="Opening the backpack"
						sample={SAMPLE_CATALOG}
					>
						{(items, isSample) => (
							<>
								<Backpack
									catalog={items}
									key={`${loadout.cls}-${at}`}
									onPick={(next) => setSlot(items, at, next)}
									pick={isSample ? undefined : kit[at]}
									slot={at}
									team={team}
								/>
								<PickDetails
									onChange={(next) => setSlot(items, at, next)}
									pick={isSample ? undefined : pick}
									slot={at}
									team={team}
								/>
							</>
						)}
					</SkeletonOf>
				</div>
			</div>
		</div>
	);
}

/** What the open slot's item can have: its skin, wear and effect, the
 * killstreak it was fetched with, and the paint of a cosmetic. */
function PickDetails({
	onChange,
	pick,
	slot,
	team,
}: {
	onChange: (next: KitItem) => void;
	/** Undefined while the slot is empty. */
	pick: KitItem | undefined;
	slot: SlotId;
	team: TeamId;
}) {
	if (!pick) {
		return null;
	}
	return (
		<>
			<ItemLookFields
				item={{ defindex: pick.defindex, kind: slotKind(slot) }}
				key={`${slot}-${pick.defindex}`}
				mode="owned"
				onChange={(look) => onChange(withLook(pick, look))}
				value={lookOf(pick)}
			/>
			<KillstreakLine onChange={onChange} pick={pick} />
			{isCosmeticSlot(slot) ? (
				<PaintRow
					onPaint={(paint) => onChange({ ...pick, paint })}
					paint={pick.paint}
					team={team}
				/>
			) : null}
		</>
	);
}

/** Says which picks the merc in 3D doesn't show, and that they are kept. */
function NotDrawn({
	catalog,
	kit,
}: {
	catalog: ClassCatalog | null;
	kit: Kit;
}) {
	const missing = catalog ? notDrawn(catalog, kit) : [];
	return missing.length > 0 ? (
		<p className="text-pretty text-center text-muted-foreground text-sm">
			Not in 3D yet: {missing.join(", ")}. Your save and link still keep{" "}
			{missing.length === 1 ? "it" : "them"}.
		</p>
	) : null;
}

function CatalogFailed({ slot }: { slot: SlotId }) {
	return (
		<div className="flex min-h-48 items-center justify-center rounded-2xl bg-muted/50 p-6 text-muted-foreground text-sm">
			The TF2 {slot === "taunt" ? "taunt" : "item"} list didn't load. Reload the
			page to try again.
		</div>
	);
}
