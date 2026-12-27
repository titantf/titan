"use client";

import { cn } from "@hype/ui/lib/utils";
// biome-ignore lint/performance/noNamespaceImport: ramka's documented compound API (Lightbox.Root, Lightbox.Slide, ...)
import * as Lightbox from "@ramka/react/lightbox";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	XIcon,
	ZoomInIcon,
	ZoomOutIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useFocusReturn } from "./focus-return";
import { useOutsideClose } from "./outside-close";
import { useViewerOpen } from "./viewer-open";
import type {
	MediaViewerProps,
	ViewerHandle,
	ViewerItem,
} from "./viewer-parts";
import { VIEWER_BUTTON, viewerCaption, viewerCount } from "./viewer-parts";

// The viewer itself (@ramka/react's gallery: slides, zoom, gestures). No page
// loads it up front: MediaViewer (media-viewer.tsx) imports it on the first
// open, and the pictures that open it are light ramka Triggers.

/** The gallery shows a thumbnail row from this many pictures (desktop). */
const STRIP_FROM = 4;

/**
 * Keeps the caption off the picture: writes the bottom row's height (caption,
 * counter, thumbnails) to --mv-bottom-row on the viewer, and media-viewer.css
 * keeps that much room plus a gap under every slide. Measured on each resize,
 * so a caption that wraps to 2 or 3 lines shrinks the picture instead of
 * sitting on it.
 */
function measureBottomRow(row: HTMLDivElement | null) {
	const viewer = row?.parentElement;
	if (!(row && viewer) || typeof ResizeObserver === "undefined") {
		return;
	}
	const observer = new ResizeObserver(([entry]) => {
		const height = entry?.borderBoxSize?.[0]?.blockSize ?? row.offsetHeight;
		viewer.style.setProperty("--mv-bottom-row", `${Math.ceil(height)}px`);
	});
	observer.observe(row);
	return () => observer.disconnect();
}

/**
 * The open slide of a video: it plays right away, with the player's own
 * controls. It doesn't zoom, and a pull on its controls doesn't close the
 * viewer. The slides beside it, and the viewer on its way out, show the still.
 */
function VideoMedia({
	item,
	size,
}: {
	item: ViewerItem;
	size: [number, number] | undefined;
}) {
	return (
		<div className="relative flex size-full items-center justify-center [container-type:size]">
			<Lightbox.Media
				className={cn(
					"mv-media overflow-hidden sm:rounded-lg",
					!size && "size-full"
				)}
				height={size?.[1]}
				width={size?.[0]}
			>
				{/* biome-ignore lint/a11y/useMediaCaption: players' own clips; nobody writes captions for them */}
				<video
					aria-label={item.alt || "Video"}
					autoPlay
					className={size ? undefined : "size-full object-contain"}
					controls
					data-ramka-no-pull
					height={size?.[1]}
					playsInline
					poster={item.src}
					src={item.video}
					width={size?.[0]}
				/>
			</Lightbox.Media>
		</div>
	);
}

function Thumbnails({
	items,
	active,
}: {
	items: readonly ViewerItem[];
	active: string | undefined;
}) {
	const ref = useRef<HTMLDivElement>(null);
	// The open picture's thumbnail stays in the visible part of the row.
	useEffect(() => {
		if (active) {
			ref.current
				?.querySelector("[data-ramka-thumbnail][data-active]")
				?.scrollIntoView({ block: "nearest", inline: "nearest" });
		}
	}, [active]);
	return (
		<Lightbox.ThumbnailGroup
			aria-label="Pictures"
			className="pointer-events-auto -mt-1 flex max-w-full gap-1.5 overflow-x-auto p-1 [scrollbar-width:none]"
			ref={ref}
		>
			{items.map((item, index) => (
				<Lightbox.Thumbnail
					aria-label={item.alt || viewerCount(index + 1, items.length)}
					className="group/thumb flex shrink-0 flex-col gap-1 rounded-md opacity-55 outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-brand data-active:opacity-100"
					index={index}
					key={item.id}
				>
					{/* biome-ignore lint/performance/noImgElement: stored versions from the media host; no next/image loader */}
					<img
						alt=""
						className="h-14 w-auto min-w-10 max-w-28 rounded-md object-cover"
						decoding="async"
						draggable={false}
						height={56}
						loading="lazy"
						src={item.thumb ?? item.src}
						width={
							item.width && item.height
								? Math.round((56 * item.width) / item.height)
								: 75
						}
					/>
					<span className="h-0.5 w-full rounded-full bg-brand opacity-0 group-data-active/thumb:opacity-100" />
				</Lightbox.Thumbnail>
			))}
		</Lightbox.ThumbnailGroup>
	);
}

/**
 * The open viewer (see MediaViewer in media-viewer.tsx for the props). Its
 * Triggers reach it through `handle`; `openAt` is the picture whose open
 * loaded this module, opened as soon as the Root is bound, and from then on
 * `handle.ready` says the Triggers and `handle.open` reach it directly.
 */
export function LightboxViewer({
	items,
	open,
	onOpenChange,
	value,
	onValueChange,
	total,
	actions,
	label = "Image viewer",
	returnFocus,
	handle,
	openAt,
}: Omit<MediaViewerProps, "children" | "handle"> & {
	handle: ViewerHandle;
	openAt?: string | null;
}) {
	const [openState, setOpenState] = useState(false);
	const [valueState, setValueState] = useState<string | undefined>();
	// Sizes of pictures without known dimensions, once their file has loaded.
	const [sizes, setSizes] = useState<Record<string, [number, number]>>({});
	const active = value ?? valueState ?? items[0]?.id;
	const activeItem = items.find((item) => item.id === active);
	const count = total ?? items.length;
	const strip = items.length >= STRIP_FROM;
	const isOpen = open ?? openState;

	// The Root binds `handle.lightbox` in a layout effect, before this effect
	// runs: the picture asked for while this module loaded opens now, and
	// grows out of its Trigger like every later open.
	// It waits a tick: StrictMode runs every effect twice in development, and
	// ramka's second run would cancel an open started in the first.
	const started = useRef<boolean>(false);
	useEffect(() => {
		handle.ready = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		if (openAt && !started.current) {
			timer = setTimeout(() => {
				started.current = true;
				handle.lightbox.open(openAt);
			}, 0);
		}
		return () => {
			clearTimeout(timer);
			handle.ready = false;
		};
	}, [handle, openAt]);

	const giveFocusBack = useFocusReturn(isOpen, () => returnFocus?.(active));
	const outsideClose = useOutsideClose(handle.lightbox);
	useViewerOpen(isOpen);

	/** A picture's own size from its loaded file, when the item has none. */
	const measure = (id: string, img: HTMLImageElement | null) => {
		const w = img?.naturalWidth;
		const h = img?.naturalHeight;
		if (img?.complete && w && h) {
			setSizes((known) => (known[id] ? known : { ...known, [id]: [w, h] }));
		}
	};

	return (
		<Lightbox.Root
			handle={handle.lightbox}
			onOpenChange={(next) => {
				setOpenState(next);
				onOpenChange?.(next);
			}}
			onOpenChangeComplete={(next) => {
				if (!next) {
					giveFocusBack();
				}
			}}
			onValueChange={(next) => {
				setValueState(next);
				onValueChange?.(next);
			}}
			open={isOpen}
			value={active}
			viewTransition="snappy"
		>
			<Lightbox.Portal>
				{/* `dark`: the backdrop is the dark card surface in both themes. */}
				<Lightbox.Backdrop className="dark mv-backdrop" />
				<Lightbox.Content
					aria-label={label}
					className="mv-content"
					data-strip={strip ? "" : undefined}
					{...outsideClose}
				>
					<Lightbox.Slides className="mv-slides">
						{items.map((item, index) => {
							const size: [number, number] | undefined =
								item.width && item.height
									? [item.width, item.height]
									: sizes[item.id];
							return (
								<Lightbox.Slide className="mv-slide" key={item.id}>
									<Lightbox.Item
										aria-label={viewerCount(index + 1, items.length)}
										aria-roledescription="slide"
										caption={viewerCaption(item)}
										index={index}
										itemId={item.id}
									>
										{item.video && isOpen && item.id === active ? (
											<VideoMedia item={item} size={size} />
										) : (
											<Lightbox.Zoom>
												<Lightbox.Media
													className={cn(
														"mv-media overflow-hidden sm:rounded-lg",
														!size && "size-full",
														item.matte && "bg-white"
													)}
													height={size?.[1]}
													width={size?.[0]}
												>
													{/* biome-ignore lint/performance/noImgElement: full-size files from the media host and user posts; no next/image loader */}
													{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad reads the file's size, not a user interaction */}
													<img
														alt={item.alt}
														className={
															size ? undefined : "size-full object-contain"
														}
														decoding="async"
														draggable={false}
														height={size?.[1]}
														onLoad={(event) => {
															if (!size) {
																measure(item.id, event.currentTarget);
															}
														}}
														// A cached file can finish before onLoad is attached.
														ref={(node) => {
															if (!size) {
																measure(item.id, node);
															}
														}}
														src={item.src}
														width={size?.[0]}
													/>
												</Lightbox.Media>
											</Lightbox.Zoom>
										)}
									</Lightbox.Item>
								</Lightbox.Slide>
							);
						})}
					</Lightbox.Slides>

					<div className="mv-chrome pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4">
						<div className="pointer-events-auto flex gap-2">
							{activeItem && actions ? actions(activeItem) : null}
						</div>
						<div className="pointer-events-auto flex gap-2">
							<Lightbox.ZoomOut aria-label="Zoom out" className={VIEWER_BUTTON}>
								<ZoomOutIcon aria-hidden="true" />
							</Lightbox.ZoomOut>
							<Lightbox.ZoomIn aria-label="Zoom in" className={VIEWER_BUTTON}>
								<ZoomInIcon aria-hidden="true" />
							</Lightbox.ZoomIn>
							<Lightbox.Close aria-label="Close" className={VIEWER_BUTTON}>
								<XIcon aria-hidden="true" />
							</Lightbox.Close>
						</div>
					</div>

					{items.length > 1 ? (
						// The wrapper fades them on pull to close: the buttons' own
						// transition-colors would override the .mv-chrome transition.
						<div className="mv-chrome">
							<Lightbox.Previous
								aria-label="Previous"
								className={cn(
									VIEWER_BUTTON,
									"absolute top-1/2 left-4 hidden -translate-y-1/2 sm:flex"
								)}
							>
								<ChevronLeftIcon aria-hidden="true" />
							</Lightbox.Previous>
							<Lightbox.Next
								aria-label="Next"
								className={cn(
									VIEWER_BUTTON,
									"absolute top-1/2 right-4 hidden -translate-y-1/2 sm:flex"
								)}
							>
								<ChevronRightIcon aria-hidden="true" />
							</Lightbox.Next>
						</div>
					) : null}

					<div
						className="mv-chrome pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-sm text-white/80"
						ref={measureBottomRow}
					>
						{/* Dark pills keep the text readable over a zoomed-in bright picture. */}
						<Lightbox.Caption className="line-clamp-2 max-w-2xl text-pretty rounded-md bg-black/55 px-2 py-0.5 backdrop-blur-sm empty:hidden sm:line-clamp-3" />
						{count > 1 ? (
							<Lightbox.Counter className="rounded-md bg-black/55 px-2 py-0.5 tabular-nums backdrop-blur-sm">
								{({ current }) => viewerCount(current, count)}
							</Lightbox.Counter>
						) : null}
						{strip ? (
							<div className="mt-2 hidden max-w-full sm:block">
								<Thumbnails active={active} items={items} />
							</div>
						) : null}
					</div>
				</Lightbox.Content>
			</Lightbox.Portal>
		</Lightbox.Root>
	);
}
