"use client";

import { cn } from "@hype/ui/lib/utils";
import { Trigger } from "@ramka/react/lightbox";
import dynamic from "next/dynamic";
import {
	type ComponentPropsWithoutRef,
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useState,
} from "react";

import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";

import type { MediaViewerProps, ViewerHandle } from "./viewer-parts";
import { createViewerHandle } from "./viewer-parts";

export type {
	MediaViewerProps,
	ViewerHandle,
	ViewerItem,
} from "./viewer-parts";
export {
	createViewerHandle,
	VIEWER_BUTTON,
	viewerCaption,
	viewerCount,
} from "./viewer-parts";

/** A thumbnail that opens the viewer: zoom cursor, a 2% lift on hover. */
export const VIEWER_THUMB =
	"transition-transform duration-200 ease-out group-hover/viewer:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover/viewer:scale-100";

/**
 * The viewer (slides, zoom, gestures: most of @ramka/react) is a chunk of its
 * own, loaded when a picture is first opened or pointed at. Pages with
 * pictures ship only the Triggers and the handle that connects them to it.
 */
const loadViewer = () => import("./viewer-lightbox");
const LightboxViewer = dynamic(
	() => loadViewer().then((m) => m.LightboxViewer),
	{ ssr: false }
);

/** Starts loading the viewer before the click (hover, focus, touch). */
const preloadViewer = preloadChunk(loadViewer);

const ViewerContext = createContext<ViewerHandle | null>(null);

function useViewerHandle(): ViewerHandle {
	const handle = useContext(ViewerContext);
	if (!handle) {
		throw new Error("A viewer Trigger must be used within a MediaViewer");
	}
	return handle;
}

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
	const handle = useViewerHandle();
	return (
		<Trigger
			handle={handle.lightbox}
			hidden
			itemId={itemId}
			render={<span />}
			tabIndex={-1}
		>
			{({ imageRef, morphRef }) => (
				<BindOrigin imageRef={imageRef} morphRef={morphRef} picture={picture} />
			)}
		</Trigger>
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
	onClick,
	onFocus,
	onPointerEnter,
	onTouchStart,
	...props
}: Omit<ComponentPropsWithoutRef<"button">, "children"> & {
	itemId: string;
	children: (imageRef: (node: HTMLImageElement | null) => void) => ReactNode;
}) {
	const handle = useViewerHandle();
	return (
		<Trigger
			{...props}
			className={cn("group/viewer cursor-zoom-in", className)}
			handle={handle.lightbox}
			itemId={itemId}
			onClick={(event) => {
				onClick?.(event);
				// Before the viewer is in, ramka has no Root to open: load it.
				if (!handle.ready) {
					handle.request?.(itemId);
				}
			}}
			onFocus={(event) => {
				onFocus?.(event);
				preloadViewer();
			}}
			onPointerEnter={(event) => {
				onPointerEnter?.(event);
				preloadViewer();
			}}
			onTouchStart={(event) => {
				onTouchStart?.(event);
				preloadViewer();
			}}
		>
			{({ imageRef }) => children(imageRef)}
		</Trigger>
	);
}

/**
 * The site's image viewer (@ramka/react): pictures over a dark backdrop,
 * with swipe, pinch and double-click zoom, pull down or a click beside the
 * picture to close (outside-close.ts), arrow keys, Esc, and a thumbnail row
 * for 4 or more pictures. `children` are the
 * thumbnails that open it (`ViewerTrigger`); `open` and `value` (the open
 * picture's id) may be controlled. `total` counts pictures that are not
 * loaded yet ("12 of 1,574"); `actions` adds buttons for the open picture.
 * `handle` opens it from code. Focus that ramka cannot give back on close goes to
 * `returnFocus(id of the open picture)` or else to what had it on open.
 * Nothing of the viewer loads until it first opens; it stays mounted after,
 * so it closes with its animation and the next open is instant.
 */
export function MediaViewer({
	children,
	handle: given,
	...viewer
}: MediaViewerProps) {
	const [own] = useState(createViewerHandle);
	const handle = given ?? own;
	// The picture asked for before the viewer was in: it opens there on load.
	const [openAt, setOpenAt] = useState<string | null>(null);
	const wanted = useOpenedOnce(Boolean(viewer.open) || openAt !== null);
	useEffect(() => {
		handle.request = setOpenAt;
		return () => {
			handle.request = undefined;
		};
	}, [handle]);
	return (
		<ViewerContext.Provider value={handle}>
			{children}
			{wanted ? (
				<LightboxViewer {...viewer} handle={handle} openAt={openAt} />
			) : null}
		</ViewerContext.Provider>
	);
}
