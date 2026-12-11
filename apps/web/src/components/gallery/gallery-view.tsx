"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { PageContainer } from "@/components/site/page-header";
import { countLabel, formatNumber } from "@/lib/format";
import { nearsEnd, scrollArea, viewTopOf } from "@/lib/scroll-area";
import type { GalleryTab } from "./gallery-hero";
import { GalleryHero } from "./gallery-hero";
import { GalleryToolbar } from "./gallery-toolbar";
import { Lightbox } from "./lightbox";
import { PhotoWall } from "./photo-wall";
import type { GalleryImage, GalleryOrder, GallerySet } from "./types";
import { groupByMonth, orderImages, yearOf } from "./wall-layout";

/** Tiles drawn at first and added by each "Show more". */
const PAGE = 48;

/** Keeps `?photo=<id>` in the address in step with the open picture. */
function writePhotoParam(id: string | null) {
	const url = new URL(window.location.href);
	if (url.searchParams.get("photo") === id) {
		return;
	}
	if (id) {
		url.searchParams.set("photo", id);
	} else {
		url.searchParams.delete("photo");
	}
	window.history.replaceState(null, "", url);
}

/**
 * One picture wall: title, year filter and order, the masonry, and the
 * full-size viewer. In date order the wall is split by month; "Shuffle" is
 * one mixed wall. It draws the pictures of `set.images`; when more exist on
 * the server (`set.total`), `onLoadMore` is asked for them near the end.
 */
export function GalleryView({
	set,
	title,
	description,
	tabs,
	base,
	montage,
	varied,
	defaultOrder = "newest",
	initialPhoto,
	seed = 1,
	onLoadMore,
	reportHref,
}: {
	set: GallerySet;
	title: string;
	description: ReactNode;
	tabs: GalleryTab[];
	/** Where the stored versions live, e.g. "https://media.titan.tf/gallery". */
	base: string;
	montage?: string;
	/** Give 16:9 screenshots different crops (the game screenshot wall). */
	varied: boolean;
	defaultOrder?: GalleryOrder;
	/** `?photo=<id>` of the request: that picture opens at once. */
	initialPhoto?: string;
	/** Seed of the first shuffle (pass the same value on server and browser). */
	seed?: number;
	onLoadMore?: (query: { order: GalleryOrder; year: string | null }) => void;
	reportHref?: (image: GalleryImage) => Route;
}) {
	const [year, setYear] = useState<string | null>(null);
	const [order, setOrder] = useState<GalleryOrder>(defaultOrder);
	const [shuffle, setShuffle] = useState(seed);
	// A linked picture further down the wall needs its tiles drawn too.
	const [visible, setVisible] = useState(() => {
		const at = initialPhoto
			? orderImages(set.images, defaultOrder, seed).findIndex(
					(image) => image.id === initialPhoto
				)
			: -1;
		return Math.ceil((at + 2) / PAGE) * PAGE || PAGE;
	});
	// The picture in the viewer (the last one after it closes) and whether it is open.
	const [openId, setOpenId] = useState<string | null>(initialPhoto ?? null);
	const [viewing, setViewing] = useState(Boolean(initialPhoto));
	const sentinel = useRef<HTMLDivElement>(null);

	const ordered = useMemo(() => {
		const inYear = year
			? set.images.filter((image) => yearOf(image) === year)
			: set.images;
		return orderImages(inYear, order, shuffle);
	}, [set.images, year, order, shuffle]);
	const shown = ordered.slice(0, visible);
	const groups = useMemo(
		() => (order === "shuffle" ? null : groupByMonth(shown)),
		[order, shown]
	);
	const totalInView = year ? (set.years[year] ?? ordered.length) : set.total;
	const more = visible < ordered.length;
	const openIndex = openId ? shown.findIndex((i) => i.id === openId) : -1;
	const isOpen = viewing && openIndex >= 0;

	// Near the end of the wall the next tiles are added without a click,
	// watched inside the box that scrolls the wall (the window when none
	// does). A reader already past the wall, in the footer, keeps "Show more":
	// adding tiles above them would keep them there and add page after page.
	useEffect(() => {
		const node = sentinel.current;
		if (!(node && more)) {
			return;
		}
		const root = scrollArea(node);
		const observer = new IntersectionObserver(
			(entries) => {
				const top = viewTopOf(root);
				if (entries.some((entry) => nearsEnd(entry, top))) {
					setVisible((count) => count + PAGE);
				}
			},
			{ root, rootMargin: "600px" }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [more]);

	// The address follows the open picture (`?photo=`), so a copied link opens it.
	useEffect(() => {
		writePhotoParam(isOpen ? openId : null);
	}, [isOpen, openId]);

	const restart = () => setVisible(PAGE);
	const show = (id: string) => {
		setOpenId(id);
		// Paging through the viewer near the end draws the next tiles.
		if (shown.findIndex((image) => image.id === id) >= shown.length - 2) {
			setVisible((count) => count + PAGE);
		}
	};
	const wall = (images: GalleryImage[], label: string, first: boolean) => (
		<PhotoWall
			base={base}
			eagerCount={first ? 8 : 0}
			images={images}
			label={label}
			set={set.id}
			varied={varied}
		/>
	);

	return (
		// `data-shell-wide`: the wall uses the full width of the window.
		<PageContainer className="max-w-[1720px]" data-shell-wide>
			<GalleryHero montage={montage} tabs={tabs} title={title}>
				{description}
			</GalleryHero>
			<GalleryToolbar
				onOrderChange={(next) => {
					setOrder(next);
					restart();
				}}
				onReshuffle={() => {
					setShuffle((value) => value + 1);
					restart();
				}}
				onYearChange={(next) => {
					setYear(next);
					restart();
				}}
				order={order}
				total={set.total}
				year={year}
				years={set.years}
			/>
			<Lightbox
				base={base}
				images={shown}
				onOpenChange={setViewing}
				onOpenIdChange={show}
				open={isOpen}
				openId={openId}
				reportHref={reportHref}
				set={set.id}
				total={totalInView}
			>
				<div className="space-y-8 pt-5">
					{ordered.length === 0 ? (
						<Empty className="border border-dashed">
							<EmptyHeader>
								<EmptyTitle>No pictures here yet.</EmptyTitle>
								<EmptyDescription>
									{year
										? `Nothing from ${year} has loaded. Pick another year.`
										: "This wall is empty."}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : null}
					{groups
						? groups.map((group, index) => (
								<section aria-labelledby={`month-${group.key}`} key={group.key}>
									<h2
										className="font-display flex items-baseline gap-2 pb-2 text-xl font-extrabold uppercase"
										id={`month-${group.key}`}
									>
										{group.label}
										<span className="text-muted-foreground font-sans text-xs font-medium normal-case tabular-nums">
											{countLabel(group.images.length, "picture")}
										</span>
									</h2>
									{wall(group.images, group.label, index === 0)}
								</section>
							))
						: wall(shown, title, true)}
				</div>
			</Lightbox>
			<div
				className="flex flex-col items-center gap-3 py-10 text-center"
				ref={sentinel}
			>
				<p className="text-muted-foreground text-sm tabular-nums">
					Showing {formatNumber(shown.length)} of {formatNumber(totalInView)}
					{year ? ` from ${year}` : ""}.
				</p>
				{more ? (
					<Button
						onClick={() => setVisible((count) => count + PAGE)}
						variant="outline"
					>
						Show more
					</Button>
				) : null}
				{!more && ordered.length < totalInView && onLoadMore ? (
					<Button onClick={() => onLoadMore({ order, year })} variant="outline">
						Load more
					</Button>
				) : null}
			</div>
		</PageContainer>
	);
}
