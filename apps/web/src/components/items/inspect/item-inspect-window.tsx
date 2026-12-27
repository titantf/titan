"use client";

// The item viewer (#2037): one item large. A model turns and zooms; an item
// without one shows its preview, a trail behind a merc for one. The figure
// is the item's own 3D preview (ItemPreview, HeadStage), so a copy looks here
// as it does everywhere else. The item's picture stands there while it loads,
// and stays, with a line, when it cannot be drawn. Opened by ItemInspectButton
// through ItemInspectHost.
import { isPetType } from "@hype/contracts/pets";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import {
	type ReactNode,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

import { HeadStage } from "@/components/bounty-heads/head-art";
import { headLabel } from "@/components/bounty-heads/head-text";
import { brokenArt } from "@/components/items/broken-mark";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { petKindLook } from "@/components/pets/pet-kind-look";
import { qualityTextColor, readableColor } from "@/lib/name-color";

import { ItemPreview } from "../preview/item-preview";
import {
	type ItemPreviewKind,
	itemPreviewKind,
} from "../preview/item-preview-kind";
import {
	type PreviewItem,
	previewKindLine,
	previewTitle,
} from "../preview/preview-data";
import { PreviewPicture } from "../preview/preview-picture";
import { UnusualEffectLine } from "../unusual-look";
import { inspectKind } from "./inspect-kind";
import { PetStage } from "./pet-stage";
import {
	createStageControl,
	MAX_ZOOM,
	MIN_ZOOM,
	type StageControl,
	StageControlContext,
} from "./stage-control";
import { Tf2Stage } from "./tf2-stage";
import { wireZoom } from "./zoom-gestures";
import "@/tf2-scene.css";

/** One press of a zoom button. */
const STEP = 1.4;

/** All of a phone's screen; a large window anywhere else. */
const WINDOW =
	"content-start gap-3 max-md:top-0 max-md:grid-rows-[auto_1fr] max-md:content-stretch max-md:left-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:pt-[max(1rem,env(safe-area-inset-top))] max-md:pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-3xl";

/** All that the words and buttons leave on a phone; most of a large screen. */
const STAGE_HEIGHT =
	"max-md:h-full max-md:grid-rows-[1fr_auto] max-md:[--stage-h:100%] md:[--stage-h:max(14rem,min(calc(100dvh-16rem),36rem))]";
/** The figure's box: what is in it never makes it higher. */
const STAGE_BOX = "max-md:min-h-56 max-md:[container-type:size]";

/** A figure with a line or buttons under it: it gets the height they leave. */
const FIGURE = "max-md:h-full max-md:grid-rows-[minmax(0,1fr)_auto]";

const PICTURE_SIZE = 512;

/** The figure itself, as high as the stage. */
function Figure({ item }: { item: PreviewItem }) {
	if (item.head) {
		return (
			<div className="h-(--stage-h) overflow-hidden rounded-xl bg-muted">
				<HeadStage label={headLabel(item.head)} look={item.head} />
			</div>
		);
	}
	if (item.tf2?.figure) {
		return <Tf2Stage figure={item.tf2.figure} name={item.name} />;
	}
	return isPetType(item.type) ? (
		<PetStage
			name={item.name}
			pet={item.pet ?? petKindLook(item.name)}
			unusual={item.unusual?.id}
		/>
	) : (
		<ItemPreview className={FIGURE} item={item} />
	);
}

/** Its one row is as high as the stage: an open row grows with the picture. */
function Picture({ item }: { item: PreviewItem }) {
	return (
		<div className="grid h-(--stage-h) grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-xl bg-muted p-6">
			<PreviewPicture
				className={brokenArt(item.wear)}
				item={item}
				size={PICTURE_SIZE}
			/>
		</div>
	);
}

function ViewButton({
	children,
	disabled,
	label,
	onClick,
}: {
	children: ReactNode;
	disabled: boolean;
	label: string;
	onClick: () => void;
}) {
	return (
		<Button
			aria-label={label}
			className="max-md:size-11"
			disabled={disabled}
			onClick={onClick}
			size="icon"
			title={label}
			variant="secondary"
		>
			{children}
		</Button>
	);
}

/** Zoom out, zoom in, reset: what the wheel and two fingers do, by keyboard. */
function ViewButtons({
	control,
	ready,
}: {
	control: StageControl;
	ready: boolean;
}) {
	const zoom = useSyncExternalStore(
		control.subscribe,
		control.zoom,
		control.zoom
	);
	return (
		<div className="flex shrink-0 gap-1.5">
			<ViewButton
				disabled={!ready || zoom <= MIN_ZOOM}
				label="Zoom out"
				onClick={() => control.zoomBy(1 / STEP)}
			>
				<ZoomOutIcon />
			</ViewButton>
			<ViewButton
				disabled={!ready || zoom >= MAX_ZOOM}
				label="Zoom in"
				onClick={() => control.zoomBy(STEP)}
			>
				<ZoomInIcon />
			</ViewButton>
			<ViewButton disabled={!ready} label="Reset view" onClick={control.reset}>
				<RotateCcwIcon />
			</ViewButton>
		</div>
	);
}

const HINTS = {
	failed: "This item can't be shown in 3D here, so this is its picture.",
	loading: "Loading in 3D",
	ready: "Drag to turn. Scroll or pinch to zoom.",
} as const;

function Viewer({ item }: { item: PreviewItem }) {
	const [control] = useState(createStageControl);
	const state = useSyncExternalStore(
		control.subscribe,
		control.state,
		control.state
	);
	const failed = state === "failed";
	const stage = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const host = stage.current;
		if (failed || !host) {
			return;
		}
		return wireZoom(host, control.zoomBy);
	}, [control, failed]);
	return (
		<div
			className={cn("item-inspect grid gap-3", STAGE_HEIGHT)}
			data-inspect={state}
		>
			{failed ? (
				<div className={STAGE_BOX}>
					<Picture item={item} />
				</div>
			) : (
				<div className={cn("relative", STAGE_BOX)} ref={stage}>
					<StageControlContext.Provider value={control}>
						<div
							className={cn(
								"max-md:h-full",
								state === "loading" && "invisible"
							)}
						>
							<Figure item={item} />
						</div>
					</StageControlContext.Provider>
					{state === "loading" ? (
						<div className="absolute inset-x-0 top-0 max-md:h-full">
							<Picture item={item} />
						</div>
					) : null}
				</div>
			)}
			<div className="flex items-center justify-between gap-3">
				<output className="text-muted-foreground text-sm">
					{HINTS[state]}
				</output>
				{failed ? null : (
					<ViewButtons control={control} ready={state === "ready"} />
				)}
			</div>
		</div>
	);
}

/** Drawn for the width of a popover: larger where there is room. */
const SMALL_KINDS: ReadonlySet<ItemPreviewKind> = new Set([
	"chat",
	"effect",
	"title",
]);

/** A preview without a model to turn: a trail, an emote, a title, a chat look. */
function Moving({ item }: { item: PreviewItem }) {
	return (
		<div
			className={cn(
				"item-inspect [--stage-h:min(calc(100dvh-14rem),36rem)]",
				SMALL_KINDS.has(itemPreviewKind(item)) && "md:[zoom:1.6]"
			)}
			data-inspect="ready"
		>
			<ItemPreview item={item} />
		</div>
	);
}

/** The colour of its quality: TF2's own for a TF2 item. */
const titleColour = ({ quality, tf2 }: PreviewItem) =>
	tf2 ? readableColor(tf2.color) : qualityTextColor(quality);

export function ItemInspectWindow({
	item,
	onOpenChange,
	open,
}: {
	item: PreviewItem;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const kind = previewKindLine(item);
	const moving = inspectKind(item) === "moving";
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent
				className={WINDOW}
				data-item-inspect=""
				onKeyDown={(event) => {
					// Only this window: one it was opened over stays.
					if (event.key === "Escape") {
						event.stopPropagation();
						onOpenChange(false);
					}
				}}
				phone="own"
			>
				<DialogHeader className="gap-1.5 pr-10">
					<DialogTitle
						className="text-lg leading-tight"
						style={{ color: titleColour(item) }}
					>
						<ColouredText text={previewTitle(item)} />
					</DialogTitle>
					<UnusualEffectLine unusual={item.unusual} />
					<DialogDescription className={cn(!kind && "sr-only")}>
						{kind ?? (moving ? "The item, large" : "The item in 3D")}
					</DialogDescription>
				</DialogHeader>
				{moving ? <Moving item={item} /> : <Viewer item={item} />}
			</DialogContent>
		</Dialog>
	);
}
