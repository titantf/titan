"use client";

// /loadout for signed-out visitors: pick a class, dress it from every TF2 item,
// from what a Steam account has equipped or from a loadout in Browse, give each
// item its skin, wear, killstreak, spells and any unusual effect, paint the
// cosmetics, pick eight taunts and share the link. The loadout lives in the
// address; Steam sign-in comes back to it, where it can be saved and worn. The
// merc stands between his weapons and his cosmetics (#7054) and stays in view
// on wide screens while the backpack scrolls beside him, in RED or BLU: the
// team paints leave their own colour on each side. He plays a taunt while its
// slot is open, else the first one.

import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { BookmarkIcon, GlobeIcon, LinkIcon, RotateCcwIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useSheetView } from "@/components/inventory/saved-loadouts/use-sheet-view";
import { WearButton } from "@/components/inventory/saved-loadouts/wear-button";
import { TOUCH_ROW } from "@/components/mvm/touch";
import { SkeletonOf } from "@/components/site/skullet";
import { LOADOUT_PAGES } from "@/config/loadout-pages";
import { scrollBehavior } from "@/lib/a11y";
import { toast } from "@/lib/toast";

import { Backpack } from "./backpack";
import { SAMPLE_CATALOG } from "./backpack-sample";
import { CatalogFailed } from "./catalog-failed";
import { ClassPicker } from "./class-picker";
import { classTitle } from "./classes";
import { FilmIt } from "./film-it";
import {
	hasTaunt,
	isWeaponSlot,
	moveTaunt,
	type SlotId,
	slotAt,
	slotsFor,
	starterKit,
} from "./loadout-kit";
import { MAX_LOADOUT_NAME } from "./loadout-link";
import { LoadoutPoster } from "./loadout-poster";
import { slotSides, TauntSlots } from "./loadout-slots";
import { loadoutHref, payloadLoadout } from "./loadouts/loadout-payload";
import { SaveLoadout } from "./loadouts/save-loadout";
import { giveLink } from "./loadouts/share-link";
import { PickDetails } from "./pick-details";
import { randomTaunt, randomViews } from "./random-slots";
import { LoadoutRandomizer } from "./randomize/loadout-randomizer";
import { rememberLoadout } from "./recent-loadouts";
import { FetchLoadout } from "./steam-loadout/fetch-loadout";
import { useSteamLoadout } from "./steam-loadout/use-steam-loadout";
import { TauntPlace } from "./taunt-place";
import { isTauntSlot } from "./taunt-slots";
import { MissingTaunts } from "./titan-taunt-note";
import { useKitCatalog } from "./use-kit-catalog";
import { useTf2Loadout } from "./use-tf2-loadout";

/* A chunk of its own, loaded when first opened. */
const LoadoutSheet = dynamic(
	() =>
		import("@/components/inventory/saved-loadouts/loadout-sheet").then(
			(m) => m.LoadoutSheet
		),
	{ ssr: false }
);

/** A backpack that starts further down the window than this is scrolled to. */
const IN_VIEW = 0.75;

/** As tall as Randomize beside it. */
const ROW_BUTTON = `flex-1 sm:flex-none ${TOUCH_ROW}`;

export function Tf2Builder() {
	const { loadout, open, reset, setClass, setHeld, setName, setSlot, setTeam } =
		useTf2Loadout();
	const team = loadout.team ?? "red";
	const steam = useSteamLoadout({ loadout, open, setClass });
	const { catalog, state, taunts } = useKitCatalog(loadout.cls);
	const [opening, setAt] = useState<SlotId>("primary");
	// He plays a taunt of the loadout, once it has one.
	const [taunting, setTaunting] = useState(false);
	const [view, setView] = useSheetView();
	const sheetMounted = useOpenedOnce(view !== null);
	const sheetClass = WEAPON_CLASSES.find(({ id }) => id === loadout.cls);
	// What the class wears now: its own picks, or what it walked in with.
	const kit = loadout.kit ?? (catalog ? starterKit(catalog, loadout.cls) : {});
	// No taunt slots while no list of taunts is out, unless the link has one.
	const { random = {} } = loadout;
	const hasTaunts = taunts !== "none" || hasTaunt(kit) || randomTaunt(random);
	const slots = slotsFor(loadout.cls, kit, hasTaunts);
	const at = slotAt(slots, opening);
	// A random slot of an opened loadout: a pick here takes its place.
	const pick = random[at] ? undefined : kit[at];
	// The taunt slots wait for the list of taunts, the others don't.
	const listState = isTauntSlot(at) && state === "ready" ? taunts : state;
	const backpack = useRef<HTMLDivElement>(null);
	const tiles = {
		at,
		catalog,
		held: slotAt(slots, loadout.held),
		kit,
		onOpen: (slot: SlotId) => {
			setAt(slot);
			setTaunting(isTauntSlot(slot));
			if (isWeaponSlot(slot)) {
				setHeld(slot);
			}
			const top = backpack.current?.getBoundingClientRect().top ?? 0;
			if (top > window.innerHeight * IN_VIEW) {
				backpack.current?.scrollIntoView({
					behavior: scrollBehavior(),
					block: "start",
				});
			}
		},
		random: randomViews({ catalog, dressed: { kit, random } }),
		slots,
		team,
	};

	return (
		<div className="space-y-5">
			<ClassPicker
				at={loadout.cls}
				onPick={(cls) => {
					setTaunting(false);
					steam.pickClass(cls);
				}}
			/>
			<div className="grid gap-5 lg:grid-cols-2">
				<LoadoutPoster
					at={at}
					catalog={catalog}
					className="min-w-0 self-start lg:[@media(min-height:52rem)]:sticky lg:top-6"
					kit={kit}
					loadout={loadout}
					onTaunting={setTaunting}
					onTeam={setTeam}
					slots={slotSides(tiles)}
					taunting={taunting}
				/>
				<div className="min-w-0 space-y-5">
					<FetchLoadout
						backTo={LOADOUT_PAGES.titan.path}
						cls={loadout.cls}
						steam={steam}
					/>
					<div className="flex flex-wrap items-center gap-2">
						<Input
							aria-label="Loadout name"
							className="min-w-0 flex-1 basis-full sm:basis-56"
							maxLength={MAX_LOADOUT_NAME}
							onChange={(event) => setName(event.target.value)}
							placeholder="Name this loadout"
							value={loadout.name}
						/>
						<SaveLoadout loadout={loadout} />
						<Button
							aria-haspopup="dialog"
							className={ROW_BUTTON}
							onClick={() => setView("mine")}
							variant="secondary"
						>
							<BookmarkIcon aria-hidden />
							My loadouts
						</Button>
						<Button
							aria-haspopup="dialog"
							className={ROW_BUTTON}
							onClick={() => setView("browse")}
							variant="secondary"
						>
							<GlobeIcon aria-hidden />
							Browse
						</Button>
						<LoadoutRandomizer
							backTo={LOADOUT_PAGES.titan.path}
							catalog={catalog}
							className="flex-1 sm:flex-none"
							kit={kit}
							loadout={loadout}
							open={open}
						/>
						<Button
							className={ROW_BUTTON}
							onClick={() => {
								rememberLoadout(loadout);
								giveLink({
									path: loadoutHref(loadout),
									title: loadout.name || `${classTitle(loadout.cls)} loadout`,
								});
							}}
							variant="secondary"
						>
							<LinkIcon aria-hidden />
							Copy link
						</Button>
						<FilmIt className={ROW_BUTTON} link={loadout} />
						<Button
							className={ROW_BUTTON}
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
					<TauntSlots {...tiles} />
					<div className="scroll-mt-20 space-y-5" ref={backpack}>
						{random[at] ? (
							<p className="text-pretty text-muted-foreground text-sm">
								This slot is random: the game picks another item at every spawn.
								Pick one here to keep that one instead.
							</p>
						) : null}
						<MissingTaunts kit={kit} />
						<SkeletonOf
							data={listState === "loading" ? null : catalog}
							error={
								listState === "failed" ? <CatalogFailed slot={at} /> : undefined
							}
							label="Opening the backpack"
							sample={SAMPLE_CATALOG}
						>
							{(items, isSample) => (
								<div className="space-y-5">
									<Backpack
										catalog={items}
										// The search stays from one taunt slot to the next.
										key={`${loadout.cls}-${isTauntSlot(at) ? "taunt" : at}`}
										onPick={(next) => {
											setTaunting(isTauntSlot(at));
											setSlot(items, at, next);
										}}
										pick={isSample ? undefined : pick}
										slot={at}
										taken={random[at] !== undefined}
										team={team}
									/>
									<PickDetails
										catalog={items}
										cls={loadout.cls}
										onChange={(next) => setSlot(items, at, next)}
										pick={isSample ? undefined : pick}
										slot={at}
										team={team}
									/>
									{isTauntSlot(at) && pick && !isSample ? (
										<TauntPlace
											kit={kit}
											onMove={(to) => {
												open({
													...loadout,
													kit: moveTaunt(kit, at, to),
													random: moveTaunt(random, at, to),
												});
												setAt(to);
											}}
											slot={at}
										/>
									) : null}
								</div>
							)}
						</SkeletonOf>
					</div>
				</div>
			</div>
			{sheetMounted && sheetClass ? (
				<LoadoutSheet
					cls={sheetClass}
					onView={setView}
					view={view}
					wearFor={(row) => (
						<WearButton
							name={row.name}
							on={false}
							onWear={() => {
								setTaunting(false);
								steam.forget();
								open(payloadLoadout(row.payload, row.name));
								toast.success(`${row.name} is on.`, {
									action: { label: "Undo", onClick: () => open(loadout) },
								});
							}}
							verb="Try on"
						/>
					)}
				/>
			) : null}
		</div>
	);
}
