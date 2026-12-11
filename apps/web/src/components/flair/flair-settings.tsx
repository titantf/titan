"use client";

import type { FlairSeasonProgress } from "@hype/contracts/flair";
import type {
	FlairItem,
	FlairKind,
	FlairLoadout,
} from "@hype/contracts/flair-catalog";
import { FLAIR_KIND_PLURAL, FLAIR_KINDS } from "@hype/contracts/flair-catalog";
import { qualityColor } from "@hype/contracts/items";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { useLook } from "@/hooks/use-look";

import { tryOn } from "./flair-model";
import type { FlairSelf } from "./flair-preview";
import {
	FlairPreview,
	listedFlairOfKind,
	lockedLabel,
	lockedReason,
	Swatch,
	seasonProgressMap,
} from "./flair-preview";

/** A line under a kind's title, for kinds that need a word of explanation. */
const KIND_NOTE: Partial<Record<FlairKind, string>> = {
	backdrop:
		"Shows behind your in-game look when that is your avatar. A Steam picture covers it.",
};

function Tile({
	kind,
	item,
	owner,
	owned,
	progress,
	selected,
	disabled,
	onLocked,
	onPick,
	onTry,
}: {
	kind: FlairKind;
	item?: FlairItem;
	owner: string;
	owned: boolean;
	/** The player's progress toward this season item, if it is one. */
	progress?: FlairSeasonProgress;
	selected: boolean;
	disabled?: boolean;
	/** A tile the player does not own was picked. */
	onLocked?: (item: FlairItem) => void;
	onPick: () => void;
	onTry: (on: boolean) => void;
}) {
	const label = item?.name ?? "None";
	const body = (
		<>
			<Swatch item={item} kind={kind} owner={owner} />
			<span className="flex min-w-0 items-center gap-1 px-0.5">
				{item && item.quality !== "Common" ? (
					<span
						aria-hidden
						className="size-1.5 shrink-0 rounded-full"
						style={{ background: qualityColor(item.quality) }}
					/>
				) : null}
				<span className="truncate font-medium text-xs">{label}</span>
			</span>
			{owned ? null : (
				<span className="flex items-center gap-1 px-0.5 text-[11px] text-muted-foreground">
					<LockIcon aria-hidden className="size-3 shrink-0" />
					<span className="truncate">
						{item ? lockedLabel(item, progress) : null}
					</span>
				</span>
			)}
		</>
	);
	const className = cn(
		"flair-tile flex min-w-0 flex-col gap-1.5 rounded-xl p-1.5 text-left outline-none ring-1 ring-foreground/10 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
		selected && "bg-muted ring-2 ring-foreground"
	);
	const tryProps = {
		onBlur: () => onTry(false),
		onFocus: () => onTry(true),
		onPointerEnter: () => onTry(true),
		onPointerLeave: () => onTry(false),
	};
	if (!owned && item) {
		// Not owned: the tile still tries the item on in the preview, and a
		// click says why it cannot be worn. It stays focusable for that.
		return (
			<button
				aria-disabled="true"
				aria-label={`${label}, locked. ${lockedReason(item, progress)}`}
				className={className}
				onClick={() => onLocked?.(item)}
				type="button"
				{...tryProps}
			>
				{body}
			</button>
		);
	}
	return (
		<button
			aria-pressed={selected}
			className={className}
			disabled={disabled}
			onClick={onPick}
			type="button"
			{...tryProps}
		>
			{body}
		</button>
	);
}

/** "Show other players' flair": a look setting kept in this browser. */
export function ShowOthersRow({
	checked,
	onChange,
}: {
	checked: boolean;
	onChange: (on: boolean) => void;
}) {
	return (
		<SettingRow
			description="Off: other players' hats, frames, backdrops, nameplates, name styles, banners and effects are not drawn. Yours still show to you. Saved on this device."
			label="Show other players' flair"
		>
			<Switch
				aria-label="Show other players' flair"
				checked={checked}
				onCheckedChange={onChange}
			/>
		</SettingRow>
	);
}

/**
 * The "Profile flair" section as a plain view (no data fetching), so the
 * dev preview page can draw it from sample data.
 */
export function FlairSettingsView({
	self,
	owned,
	equipped,
	pending = false,
	seasonProgress,
	showOthers,
	onEquip,
	onLocked,
	onShowOthers,
}: {
	self: FlairSelf;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending?: boolean;
	/**
	 * Progress toward the open season's items (GET /api/flair/mine). A season
	 * item the player does not own is listed only while its entry is open.
	 */
	seasonProgress?: readonly FlairSeasonProgress[];
	showOthers: boolean;
	onEquip: (kind: FlairKind, itemId: string | null) => void;
	onLocked?: (item: FlairItem) => void;
	onShowOthers: (on: boolean) => void;
}) {
	const [trying, setTrying] = useState<{
		kind: FlairKind;
		id: string | null;
	}>();
	const shown = tryOn(equipped, trying);
	const progress = seasonProgressMap(seasonProgress);
	return (
		<SettingsCard
			description="Hats, frames, backdrops, nameplates, name styles, banners and effects other players see on your profile and next to your name. Point at an item to try it on."
			id="flair"
			title="Profile flair"
		>
			<div className="pt-1 pb-4">
				<FlairPreview loadout={shown} self={self} />
			</div>
			{FLAIR_KINDS.map((kind) => (
				<fieldset className="space-y-2 py-4" key={kind}>
					<legend className="float-left mb-2 w-full font-medium text-sm">
						{FLAIR_KIND_PLURAL[kind]}
					</legend>
					{KIND_NOTE[kind] ? (
						<p className="clear-both text-muted-foreground text-xs">
							{KIND_NOTE[kind]}
						</p>
					) : null}
					<div className="clear-both grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-7">
						<Tile
							disabled={pending}
							kind={kind}
							onPick={() => onEquip(kind, null)}
							onTry={(on) => setTrying(on ? { id: null, kind } : undefined)}
							owned
							owner={self.steamId}
							selected={equipped[kind] === undefined}
						/>
						{listedFlairOfKind(kind, owned, progress).map((item) => (
							<Tile
								disabled={pending}
								item={item}
								key={item.id}
								kind={kind}
								onLocked={onLocked}
								onPick={() => onEquip(kind, item.id)}
								onTry={(on) =>
									setTrying(on ? { id: item.id, kind } : undefined)
								}
								owned={owned.has(item.id)}
								owner={self.steamId}
								progress={progress.get(item.id)}
								selected={equipped[kind] === item.id}
							/>
						))}
					</div>
				</fieldset>
			))}
			<ShowOthersRow checked={showOthers} onChange={onShowOthers} />
		</SettingsCard>
	);
}

/**
 * Settings, Look and feel: what you wear lives in Loadout (profile look) and
 * the backpack (Cosmetics); Settings keeps the viewing switch and points there.
 */
export function FlairSettings() {
	const { look, setLook } = useLook();
	return (
		<SettingsCard
			description="Your hats, frames, backdrops, name styles, nameplates, banners and effects are worn from your Loadout, next to your in-game presets. Everything you own is in the Cosmetics part of your backpack."
			id="flair"
			title="Profile flair"
		>
			<div className="flex flex-wrap gap-2 pt-1 pb-4">
				<Button
					nativeButton={false}
					render={<Link href="/loadout#look" />}
					size="sm"
				>
					Open Loadout
				</Button>
				<Button
					nativeButton={false}
					render={<Link href="/inventory?category=cosmetics" />}
					size="sm"
					variant="outline"
				>
					Open backpack
				</Button>
			</div>
			<ShowOthersRow
				checked={look.flairOthers}
				onChange={(flairOthers) => setLook({ flairOthers })}
			/>
		</SettingsCard>
	);
}
