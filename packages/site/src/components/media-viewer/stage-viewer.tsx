"use client";

import { cn } from "@hype/ui/lib/utils";
// biome-ignore lint/performance/noNamespaceImport: ramka's documented compound API (Lightbox.Root, Lightbox.Slide, ...)
import * as Lightbox from "@ramka/react/lightbox";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useHydrated } from "@/hooks/use-hydrated";

import { useFocusReturn } from "./focus-return";
import { VIEWER_BUTTON, viewerCount } from "./media-viewer";
import { useOutsideClose } from "./outside-close";
import { useViewerOpen } from "./viewer-open";

/** One slide that is not a picture: a 3D model, a canvas, a drawing. */
export interface StageItem {
	/** The caption under it. */
	caption?: string;
	id: string;
}

/**
 * The site's full-screen viewer (ramka, with media-viewer.css's look) for
 * slides that draw themselves: `render(item, active)` fills a square of
 * `size` px that ramka fits to the screen. Only the open slide is `active`,
 * so a heavy stage (a WebGL canvas) runs for one slide at a time. The stage
 * may take drags (it is marked `data-ramka-no-pull`, so turning a 3D model
 * does not pull the viewer closed); arrows, the arrow keys, Esc, a click
 * beside the stage and the focus back on close work as in the picture viewer.
 * Controlled: `open` and `value` (the open slide's id). A page whose address
 * already names the slide opens it once it runs in the browser: the server has
 * no place to draw it, and React then drew the whole page again.
 */
export function StageViewer<T extends StageItem>({
	items,
	open: wanted,
	onOpenChange,
	value,
	onValueChange,
	render,
	label = "Viewer",
	size = 720,
}: {
	items: readonly T[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
	value: string | undefined;
	onValueChange: (id: string) => void;
	render: (item: T, active: boolean) => ReactNode;
	label?: string;
	size?: number;
}) {
	const open = useHydrated() && wanted;
	const [handle] = useState(() => Lightbox.createHandle());
	const giveFocusBack = useFocusReturn(open);
	const outsideClose = useOutsideClose(handle);
	useViewerOpen(open);
	return (
		<Lightbox.Root
			handle={handle}
			onOpenChange={onOpenChange}
			onOpenChangeComplete={(next) => {
				if (!next) {
					giveFocusBack();
				}
			}}
			onValueChange={onValueChange}
			open={open}
			value={value}
		>
			<Lightbox.Portal>
				{/* `dark`: the backdrop is the dark card surface in both themes. */}
				<Lightbox.Backdrop className="dark mv-backdrop" />
				<Lightbox.Content
					aria-label={label}
					className="mv-content"
					{...outsideClose}
				>
					<Lightbox.Slides className="mv-slides">
						{items.map((item, index) => (
							<Lightbox.Slide className="mv-slide" key={item.id}>
								<Lightbox.Item
									aria-label={viewerCount(index + 1, items.length)}
									aria-roledescription="slide"
									caption={item.caption}
									index={index}
									itemId={item.id}
								>
									{/*
									 * Lightbox.Zoom's box without the zoom (a drag turns the
									 * model, it does not pan): a size container that centres
									 * the square, so ramka's cqw/cqh fit measures the slide
									 * and not the whole window.
									 */}
									<div
										className="relative flex size-full items-center justify-center"
										style={{ containerType: "size" }}
									>
										<Lightbox.Media
											className="mv-media flex items-center justify-center"
											data-ramka-no-pull=""
											height={size}
											width={size}
										>
											{render(item, open && item.id === value)}
										</Lightbox.Media>
									</div>
								</Lightbox.Item>
							</Lightbox.Slide>
						))}
					</Lightbox.Slides>

					<div className="mv-chrome pointer-events-none absolute inset-x-0 top-0 flex items-start justify-end gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4">
						<Lightbox.Close
							aria-label="Close"
							className={cn(VIEWER_BUTTON, "pointer-events-auto")}
						>
							<XIcon aria-hidden="true" />
						</Lightbox.Close>
					</div>

					{items.length > 1 ? (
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

					<div className="mv-chrome pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-sm text-white/80">
						<Lightbox.Caption className="line-clamp-3 max-w-2xl text-pretty rounded-md bg-black/55 px-2 py-0.5 backdrop-blur-sm empty:hidden" />
						{items.length > 1 ? (
							<Lightbox.Counter className="rounded-md bg-black/55 px-2 py-0.5 tabular-nums backdrop-blur-sm">
								{({ current }) => viewerCount(current, items.length)}
							</Lightbox.Counter>
						) : null}
					</div>
				</Lightbox.Content>
			</Lightbox.Portal>
		</Lightbox.Root>
	);
}
