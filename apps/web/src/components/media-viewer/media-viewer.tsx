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
import {
	type ComponentPropsWithoutRef,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

import { formatNumber } from "@/lib/format";

/** One picture in the viewer. */
export interface ViewerItem {
	/** What the picture shows, for screen readers ("" when unknown). */
	alt: string;
	/** Real caption text only: nothing shows without it. */
	caption?: string;
	height?: number;
	id: string;
	/** Drawn on white: a transparent picture made for a light page. */
	matte?: boolean;
	/** A second fact after the caption, such as the date. */
	meta?: string;
	/** The full-size file. */
	src: string;
	/** A small version for the thumbnail row (else `src`). */
	thumb?: string;
	width?: number;
}

/**
 * The viewer's round control: 40 px, and 44 px for a thumb on a phone. Dark
 * and blurred so it stays readable over a zoomed-in white picture.
 */
export const VIEWER_BUTTON =
	"flex size-11 shrink-0 items-center justify-center rounded-full bg-black/55 text-white outline-none ring-1 ring-white/15 backdrop-blur-sm transition-colors hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-2 focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-40 data-disabled:pointer-events-none data-disabled:opacity-40 sm:size-10 [&_svg]:size-5";

/** A thumbnail that opens the viewer: zoom cursor, a 2% lift on hover. */
export const VIEWER_THUMB =
	"transition-transform duration-200 ease-out group-hover/viewer:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover/viewer:scale-100";

/** The gallery shows a thumbnail row from this many pictures (desktop). */
const STRIP_FROM = 4;

/** The caption line: the caption, then the date or other fact. */
export const viewerCaption = (item: ViewerItem): string | undefined =>
	[item.caption, item.meta].filter(Boolean).join(" · ") || undefined;

/** "3 of 12". */
export const viewerCount = (at: number, total: number) =>
	`${formatNumber(at)} of ${formatNumber(total)}`;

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

/** Opens a viewer from code: pass it to `MediaViewer`, then `handle.open(id)`. */
export const createViewerHandle = () => Lightbox.createHandle();
export type ViewerHandle = ReturnType<typeof createViewerHandle>;

/**
 * Makes `picture`, a picture this viewer does not render (one in server
 * HTML), the place `itemId` grows out of on open and shrinks back into on
 * close, like a `ViewerTrigger` thumbnail. Goes in `MediaViewer`'s children
 * as a hidden stand-in; open it with the viewer's `handle.open(itemId)`.
 */
export function ViewerOrigin({
	itemId,
	picture,
}: {
	itemId: string;
	picture: HTMLImageElement;
}) {
	return (
		<Lightbox.Trigger hidden itemId={itemId} render={<span />} tabIndex={-1}>
			{({ imageRef, morphRef }) => (
				<BindOrigin imageRef={imageRef} morphRef={morphRef} picture={picture} />
			)}
		</Lightbox.Trigger>
	);
}

function BindOrigin({
	picture,
	imageRef,
	morphRef,
}: {
	picture: HTMLImageElement;
	imageRef: (node: HTMLImageElement | null) => void;
	morphRef: (node: HTMLElement | null) => void;
}) {
	useLayoutEffect(() => {
		imageRef(picture);
		morphRef(picture);
		return () => {
			imageRef(null);
			morphRef(null);
		};
	}, [picture, imageRef, morphRef]);
	return null;
}

/**
 * A picture that opens the viewer at `itemId`. `children` gets the ref for
 * the thumbnail <img>, so the open grows out of it and the small file shows
 * while the big one loads.
 */
export function ViewerTrigger({
	itemId,
	className,
	children,
	...props
}: Omit<ComponentPropsWithoutRef<"button">, "children"> & {
	itemId: string;
	children: (imageRef: (node: HTMLImageElement | null) => void) => ReactNode;
}) {
	return (
		<Lightbox.Trigger
			{...props}
			className={cn("group/viewer cursor-zoom-in", className)}
			itemId={itemId}
		>
			{({ imageRef }) => children(imageRef)}
		</Lightbox.Trigger>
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
			className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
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
 * The site's image viewer (@ramka/react): pictures over a dark backdrop,
 * with swipe, pinch and double-click zoom, pull down to close, arrow keys,
 * Esc, and a thumbnail row for 4 or more pictures. `children` are the
 * thumbnails that open it (`ViewerTrigger`); `open` and `value` (the open
 * picture's id) may be controlled. `total` counts pictures that are not
 * loaded yet ("12 of 1,574"); `actions` adds buttons for the open picture.
 * `handle` opens it from code. Focus that ramka cannot give back on close goes to
 * `returnFocus(id of the open picture)` or else to what had it on open.
 */
export function MediaViewer({
	items,
	children,
	open,
	onOpenChange,
	value,
	onValueChange,
	total,
	actions,
	label = "Image viewer",
	returnFocus,
	handle,
}: {
	items: readonly ViewerItem[];
	children?: ReactNode;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	value?: string;
	onValueChange?: (id: string) => void;
	total?: number;
	actions?: (item: ViewerItem) => ReactNode;
	label?: string;
	returnFocus?: (id: string | undefined) => HTMLElement | null | undefined;
	/** Opens the viewer from code (`createViewerHandle`). */
	handle?: ViewerHandle;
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

	// What had focus as the viewer opened (before ramka moves it inside).
	const opener = useRef<HTMLElement | null>(null);
	useLayoutEffect(() => {
		if (isOpen && document.activeElement instanceof HTMLElement) {
			opener.current = document.activeElement;
		}
	}, [isOpen]);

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
			handle={handle}
			onOpenChange={(next) => {
				setOpenState(next);
				onOpenChange?.(next);
			}}
			onOpenChangeComplete={(next) => {
				if (next) {
					return;
				}
				// Without a Trigger, ramka has nothing to give focus back to.
				requestAnimationFrame(() => {
					if (document.activeElement !== document.body) {
						return;
					}
					const back = returnFocus?.(active);
					const target = back?.isConnected ? back : opener.current;
					if (target?.isConnected) {
						target.focus({ preventScroll: true });
					}
				});
			}}
			onValueChange={(next) => {
				setValueState(next);
				onValueChange?.(next);
			}}
			open={isOpen}
			value={active}
			viewTransition="snappy"
		>
			{children}
			<Lightbox.Portal>
				{/* `dark`: the backdrop is the dark card surface in both themes. */}
				<Lightbox.Backdrop className="dark mv-backdrop" />
				<Lightbox.Content
					aria-label={label}
					className="mv-content"
					data-strip={strip ? "" : undefined}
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
