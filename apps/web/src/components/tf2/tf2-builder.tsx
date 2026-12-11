"use client";

// The TF2 builder: pick a class, dress it from every TF2 item, paint the
// cosmetics, save it to the account and share the link. Works signed out:
// the loadout lives in the address, and only saving needs an account. The
// merc stays in view on wide screens while the backpack scrolls beside it.

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { ClapperboardIcon, LinkIcon, RotateCcwIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRef, useState } from "react";
import { SkeletonOf } from "@/components/site/skullet";
import { toast } from "@/lib/toast";

import { Backpack } from "./backpack";
import { SAMPLE_CATALOG } from "./backpack-sample";
import { ClassPicker } from "./class-picker";
import type { SlotId } from "./loadout-kit";
import { isWeaponSlot, mercSpec, slotPick, starterKit } from "./loadout-kit";
import type { LoadoutLink } from "./loadout-link";
import { filmHref, MAX_LOADOUT_NAME } from "./loadout-link";
import { LoadoutSlots } from "./loadout-slots";
import { OpenedBy, SaveLoadout } from "./loadouts/save-loadout";
import { useOpenedLoadout } from "./loadouts/use-opened-loadout";
import { MercPoster } from "./merc-poster";
import { PaintRow } from "./paint-row";
import { rememberLoadout } from "./recent-loadouts";
import { useCatalog } from "./use-catalog";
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
	const { loadout, open, reset, setClass, setHeld, setName, setSlot } =
		useTf2Loadout();
	const opened = useOpenedLoadout(open);
	const { catalog, state } = useCatalog(loadout.cls);
	const [at, setAt] = useState<SlotId>("primary");
	const nameField = useRef<HTMLInputElement>(null);
	// Save was pressed with no name: the field says so until one is typed.
	const [nameMissing, setNameMissing] = useState(false);
	// What the class wears now: its own picks, or what it walked in with.
	const kit = loadout.kit ?? (catalog ? starterKit(catalog, loadout.cls) : {});
	const spec = mercSpec(
		catalog,
		loadout.cls,
		loadout.kit,
		loadout.held,
		loadout.effect
	);
	const pick = slotPick(catalog, kit, at);

	return (
		<div className="space-y-5">
			<ClassPicker at={loadout.cls} onPick={setClass} />
			<div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
				<div className="self-start lg:sticky lg:top-6">
					<MercPoster name={loadout.name} spec={spec} />
				</div>
				<div className="min-w-0 space-y-5">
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
							onClick={reset}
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
					/>
					<SkeletonOf
						data={catalog}
						error={state === "failed" ? <CatalogFailed /> : undefined}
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
								/>
								{!isWeaponSlot(at) && pick && !isSample ? (
									<PaintRow
										onPaint={(paint) => setSlot(items, at, { ...pick, paint })}
										paint={pick.paint}
									/>
								) : null}
							</>
						)}
					</SkeletonOf>
				</div>
			</div>
		</div>
	);
}

function CatalogFailed() {
	return (
		<div className="flex min-h-48 items-center justify-center rounded-2xl bg-muted/50 p-6 text-muted-foreground text-sm">
			The TF2 item list didn't load. Reload the page to try again.
		</div>
	);
}
