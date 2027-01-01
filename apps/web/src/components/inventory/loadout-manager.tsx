"use client";

import type { LoadoutPresetView } from "@hype/contracts/loadout-presets";
import { loadoutLayer } from "@hype/contracts/preset-ids";
import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Spinner } from "@hype/ui/components/spinner";
import { Switch } from "@hype/ui/components/switch";
import {
	Tabs,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { EllipsisIcon, PlusIcon, ShuffleIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { lazy, useId, useState } from "react";
import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { ItemGridSkeleton } from "@/components/items/item-tile";
import { QueryError } from "@/components/site/query-state";
import { presetTitle } from "./equip-words";
import type { ShownSlot } from "./loadout-changes";
import { LoadoutSlots } from "./loadout-slots";
import { movedIds } from "./preset-changes";
import type { PresetDialog } from "./preset-menu";
import { shownSlots } from "./shown-slots";
import { MOMENT_CHOICES, PRESET_LIST } from "./shuffle-slots";
import type { LoadoutPresetsResponse } from "./types";
import { useSetActivePreset } from "./use-loadout";
import { type LoadoutStart, useLoadoutStart } from "./use-loadout-start";
import {
	useClearPreset,
	useDeletePreset,
	useEditPreset,
	useNewPreset,
	useOrderPresets,
	useShufflePreset,
} from "./use-presets";

/* The dialogs and the menu are chunks of their own, loaded on first open. */
const SlotPicker = dynamic(
	() => import("./slot-picker").then((m) => m.SlotPicker),
	{ ssr: false }
);
/* The servers with a preset of their own (#169). */
const ServerPresetsDialog = dynamic(
	() => import("./server-presets-dialog").then((m) => m.ServerPresetsDialog),
	{ ssr: false }
);
const PresetSettingsDialog = dynamic(
	() => import("./preset-settings-dialog").then((m) => m.PresetSettingsDialog),
	{ ssr: false }
);
const PresetShuffleDialog = dynamic(
	() => import("./preset-shuffle-dialog").then((m) => m.PresetShuffleDialog),
	{ ssr: false }
);
const PresetCopyDialog = dynamic(
	() => import("./preset-copy-dialog").then((m) => m.PresetCopyDialog),
	{ ssr: false }
);
const PresetListDialog = dynamic(
	() => import("./preset-list-dialog").then((m) => m.PresetListDialog),
	{ ssr: false }
);
const PresetClasses = dynamic(() =>
	import("./preset-classes").then((m) => m.PresetClasses)
);
const loadMenu = () => import("./preset-menu");
const PresetMenu = lazy(() =>
	loadMenu().then((m) => ({ default: m.PresetMenu }))
);
const preloadMenu = preloadChunk(loadMenu);

const intoView = (tab: HTMLElement | null) =>
	tab?.scrollIntoView({ block: "nearest", inline: "nearest" });

/** The player's presets in their order; a dot marks the one in use. */
function PresetTabs({
	active,
	adding,
	onAdd,
	onShow,
	preset,
	presets,
}: {
	active: number;
	adding: boolean;
	onAdd: () => void;
	onShow: (id: number) => void;
	preset: number;
	presets: readonly LoadoutPresetView[];
}) {
	return (
		<div className="flex min-w-0 items-center gap-1">
			<Tabs
				className="min-w-0"
				onValueChange={(value) => onShow(Number(value))}
				value={String(preset)}
			>
				<TabsScroller>
					<TabsList>
						{presets.map(({ id, name }) => (
							<TabsTrigger
								className="px-2.5"
								key={id}
								ref={id === preset ? intoView : undefined}
								value={String(id)}
							>
								<span className="max-w-40 truncate">{name}</span>
								{id === active ? (
									<span className="size-1.5 rounded-full bg-success">
										<span className="sr-only">in use</span>
									</span>
								) : null}
							</TabsTrigger>
						))}
					</TabsList>
				</TabsScroller>
			</Tabs>
			<Button
				aria-label="Add a preset"
				disabled={adding}
				onClick={onAdd}
				size="icon"
				title="Add a preset"
				variant="ghost"
			>
				{adding ? <Spinner /> : <PlusIcon />}
			</Button>
		</div>
	);
}

/** One preset: what can be done with it, its classes and its slots (#2024). */
function PresetView({
	data,
	onShow,
	preset,
}: {
	data: LoadoutPresetsResponse;
	/** Null is the one in use. */
	onShow: (id: number | null) => void;
	preset: LoadoutPresetView;
}) {
	const { activePreset, presets } = data;
	const { id, locks, perClass } = preset;
	const switchId = useId();
	const memory = useListMemory(PRESET_LIST, useSearchParams());
	const [picking, setPicking] = useState<{
		preset: number;
		slot: ShownSlot;
		tip?: string;
	} | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);
	const [dialog, setDialog] = useState<PresetDialog | null>(null);
	const opened = {
		copy: useOpenedOnce(dialog === "copy"),
		list: useOpenedOnce(dialog === "list"),
		settings: useOpenedOnce(dialog === "settings"),
		shuffle: useOpenedOnce(dialog === "shuffle"),
	};
	const close = () => setDialog(null);

	const setActive = useSetActivePreset();
	const edit = useEditPreset();
	const order = useOrderPresets();
	const duplicate = useNewPreset(onShow);
	const clear = useClearPreset();
	const remove = useDeletePreset(() => onShow(null));
	const shuffle = useShufflePreset();
	const busy = duplicate.isPending || clear.isPending || remove.isPending;

	const picks = perClass ? memory.values.picks : "";
	const cls = WEAPON_CLASSES.find((one) => one.id === picks);
	const layer = loadoutLayer(id, cls?.classType);
	const slots = shownSlots(data, layer);
	const title = presetTitle(preset.name);
	const at = presets.indexOf(preset);
	const from = preset.shuffle?.from ?? memory.values.pool;
	const shuffleSlots = (only: number[]) =>
		shuffle.mutate({ from, layer, slots: only });

	const menuTrigger = (
		<Button
			aria-label={`More for ${title}`}
			size="icon"
			title="More"
			variant="outline"
		>
			{busy ? <Spinner /> : <EllipsisIcon />}
		</Button>
	);

	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 items-center gap-2">
					<h2 className="truncate font-medium">{title}</h2>
					{id === activePreset ? (
						<Badge variant="secondary">In use</Badge>
					) : null}
				</div>
				<div className="flex items-center gap-2">
					{id === activePreset ? null : (
						<Button onClick={() => setActive.mutate(id)}>Use</Button>
					)}
					<Button onClick={() => setDialog("shuffle")} variant="outline">
						{shuffle.isPending ? <Spinner /> : <ShuffleIcon aria-hidden />}
						Shuffle
					</Button>
					<LazyMenu
						popup={
							<PresetMenu
								busy={busy}
								first={at === 0}
								last={at === presets.length - 1}
								onClear={() => clear.mutate(layer)}
								onDelete={() => remove.mutate(id)}
								onDuplicate={() => duplicate.mutate(id)}
								onMove={(by) => order.mutate(movedIds(presets, id, by))}
								onOpen={setDialog}
								title={title}
								trigger={menuTrigger}
							/>
						}
						preload={preloadMenu}
						trigger={menuTrigger}
					/>
				</div>
			</div>

			<div className="space-y-3">
				<div className="flex items-center gap-2">
					<Switch
						checked={perClass}
						id={switchId}
						onCheckedChange={(on) =>
							edit.mutate({ change: { perClass: on }, id })
						}
					/>
					<Label htmlFor={switchId}>Different per class</Label>
				</div>
				{perClass ? (
					<PresetClasses
						at={picks}
						layers={data.layers}
						onPick={(next) => memory.set({ picks: next })}
						preset={id}
					/>
				) : null}
				{preset.shuffle ? (
					<p className="text-muted-foreground text-sm">
						Shuffles by itself:{" "}
						{MOMENT_CHOICES.find(
							(one) => one.id === preset.shuffle?.when
						)?.name.toLowerCase()}
						. The items below are for when you turn that off.
					</p>
				) : null}
			</div>

			<LoadoutSlots
				activePreset={activePreset}
				layer={layer}
				locks={locks}
				onPick={(slot, tip) => setPicking({ preset: layer, slot, tip })}
				onPicks={(next) => memory.set({ picks: next })}
				onShuffle={shuffle.isPending ? undefined : shuffleSlots}
				picks={picks}
				preset={id}
				slots={slots}
			/>

			{pickerMounted ? (
				<SlotPicker
					onClose={() => setPicking(null)}
					onShuffle={shuffleSlots}
					target={picking}
				/>
			) : null}
			{opened.settings ? (
				<PresetSettingsDialog
					onOpenChange={close}
					open={dialog === "settings"}
					preset={preset}
				/>
			) : null}
			{opened.shuffle ? (
				<PresetShuffleDialog
					layer={layer}
					onOpenChange={close}
					onPool={(pool) => memory.set({ pool })}
					open={dialog === "shuffle"}
					pool={memory.values.pool}
					preset={preset}
					slots={data.slots}
					title={cls ? `${title}, ${cls.name}` : title}
				/>
			) : null}
			{opened.copy ? (
				<PresetCopyDialog
					cls={picks}
					key={layer}
					onOpenChange={close}
					open={dialog === "copy"}
					preset={preset}
					presets={presets}
				/>
			) : null}
			{opened.list ? (
				<PresetListDialog
					activePreset={activePreset}
					onOpenChange={close}
					onShow={onShow}
					open={dialog === "list"}
					presets={presets}
					randomPreset={data.randomPreset}
				/>
			) : null}
		</>
	);
}

/** The preset in the address. */
const PRESET_KEY = "preset";

/**
 * Which preset is open stands in the address, so a reload and Back bring it
 * again (#6469). Null is the one in use.
 */
function useOpenPreset(): [
	asked: string | null,
	open: (id: number | null) => void,
] {
	const pathname = usePathname();
	const asked = useSearchParams().get(PRESET_KEY);
	const open = (id: number | null) => {
		// The answer to "Add" or "Delete" can come on another page.
		if (window.location.pathname !== pathname) {
			return;
		}
		const url = new URL(window.location.href);
		if (id === null) {
			url.searchParams.delete(PRESET_KEY);
		} else {
			url.searchParams.set(PRESET_KEY, String(id));
		}
		window.history.replaceState(
			null,
			"",
			`${url.pathname}${url.search}${url.hash}`
		);
	};
	return [asked, open];
}

/**
 * loadout.php: the player's presets of every in-game slot with item picker,
 * and the weapons kept in MvM per class (loadout-slots.tsx). The site look is
 * the Loadout's Website part (components/loadout/site-look.tsx).
 */
export function LoadoutManager({
	start,
}: {
	/** What the page has read already. */
	start?: LoadoutStart;
}) {
	const [asked, show] = useOpenPreset();
	const [serversOpen, setServersOpen] = useState(false);
	const serversMounted = useOpenedOnce(serversOpen);

	const query = useLoadoutStart(start);
	const { data } = query;
	const add = useNewPreset(show);
	const active = data?.activePreset ?? 0;
	const presets = data?.presets ?? [];
	// The one in use until another is picked, also once that one is gone.
	const shown =
		presets.find(({ id }) => String(id) === asked) ??
		presets.find(({ id }) => id === active) ??
		presets[0];
	const tied = Object.keys(data?.serverPresets ?? {}).length;

	return (
		<div className="space-y-5">
			{data && shown ? (
				<>
					<div className="flex flex-wrap items-center justify-between gap-3">
						<PresetTabs
							active={active}
							adding={add.isPending}
							onAdd={() => add.mutate(null)}
							onShow={show}
							preset={shown.id}
							presets={presets}
						/>
						<Button onClick={() => setServersOpen(true)} variant="outline">
							{tied > 0 ? `Servers (${tied})` : "Servers"}
						</Button>
					</div>
					<PresetView data={data} onShow={show} preset={shown} />
				</>
			) : null}

			{query.isPending ? <ItemGridSkeleton count={32} /> : null}
			{query.error ? (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load your loadout"
				/>
			) : null}

			{serversMounted ? (
				<ServerPresetsDialog onOpenChange={setServersOpen} open={serversOpen} />
			) : null}
		</div>
	);
}
