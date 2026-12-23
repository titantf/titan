"use client";

import {
	cardDomain,
	cardLinkOf,
	type LinkCard as LinkCardData,
	mayHoldLink,
} from "@hype/contracts/link-cards";
import { isOwnHref, ownSitePath } from "@hype/contracts/own-site";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import {
	SKULLET_BLOCK,
	SkeletonOf,
	useIsSample,
} from "@/components/site/skullet";
import { api } from "@/lib/api-client";

/**
 * Link cards (#237), drawn as X draws them: a post's first outside link
 * shows the page's picture, title, description and site under the text. The
 * server reads the page (GET /api/social/link-card, behind its SSRF guard)
 * and picks the layout: a wide picture on top, a small square one beside the
 * text, or text only.
 */

/** Third-party pages: a new tab, no opener, no referrer, no search credit. */
const OUTSIDE_LINK = {
	rel: "noopener noreferrer nofollow ugc",
	target: "_blank",
} as const;

/** The server keeps a card a day; a page asks again after an hour. */
const CARD_STALE_MS = 3_600_000;

/** Layout only: the size of a typical card while the real one loads. */
const SAMPLE_CARD: LinkCardData = {
	description:
		"A sentence or two from the page that says what it is about, as most pages give one.",
	domain: "example.com",
	image: { height: 630, url: "", width: 1200 },
	layout: "large",
	siteName: null,
	title: "The page title, often long enough to take a whole line",
	url: "https://example.com/",
};

function useLinkCard(url: string | null) {
	const sample = useIsSample();
	return useQuery({
		enabled: Boolean(url) && !sample,
		queryFn: () =>
			api.get<{ card: LinkCardData | null }>("/api/social/link-card", {
				url: url ?? "",
			}),
		queryKey: ["link-card", url],
		retry: false,
		staleTime: CARD_STALE_MS,
	});
}

/** The card's picture; a picture that will not load leaves the text alone. */
function CardPicture({
	card,
	isSample,
	onBroken,
}: {
	card: LinkCardData;
	isSample: boolean;
	onBroken: () => void;
}) {
	const large = card.layout === "large";
	const frame = large
		? "aspect-[1.91/1] w-full border-border border-b"
		: "size-[88px] shrink-0 border-border border-r sm:size-[128px]";
	if (isSample || !card.image) {
		return <div className={cn("bg-muted", frame)} {...SKULLET_BLOCK} />;
	}
	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event, not a user interaction
		// biome-ignore lint/performance/noImgElement: an outside picture the server checked; the site has no image proxy
		<img
			alt=""
			className={cn("bg-muted object-cover", frame, large ? "h-auto" : "")}
			decoding="async"
			height={card.image.height ?? undefined}
			loading="lazy"
			onError={onBroken}
			referrerPolicy="no-referrer"
			src={card.image.url}
			width={card.image.width ?? undefined}
		/>
	);
}

function CardText({ card, large }: { card: LinkCardData; large: boolean }) {
	return (
		<div
			className={cn(
				"flex min-w-0 flex-1 flex-col justify-center gap-0.5",
				large ? "px-3 py-2.5" : "px-3 py-2"
			)}
		>
			<span className="truncate text-[13px] text-muted-foreground leading-4">
				{card.siteName && card.siteName.toLowerCase() !== card.domain
					? `${card.domain} · ${card.siteName}`
					: card.domain}
			</span>
			<span className="line-clamp-2 break-words font-medium text-[15px] text-foreground leading-5">
				{card.title}
			</span>
			{card.description ? (
				<span
					className={cn(
						"break-words text-[14px] text-muted-foreground leading-5",
						large ? "line-clamp-2" : "line-clamp-2 max-sm:hidden"
					)}
				>
					{card.description}
				</span>
			) : null}
		</div>
	);
}

/** The card's box: one link for the whole card, or a plain box in a preview. */
function CardLink({
	children,
	className,
	href,
	inert,
}: {
	children: ReactNode;
	className: string;
	href: string;
	inert: boolean;
}) {
	if (inert) {
		return <div className={className}>{children}</div>;
	}
	const path = ownSitePath(href);
	if (path) {
		return (
			<Link className={className} href={path as Route}>
				{children}
			</Link>
		);
	}
	if (isOwnHref(href)) {
		return (
			<a className={className} href={href}>
				{children}
			</a>
		);
	}
	return (
		<a className={className} href={href} {...OUTSIDE_LINK}>
			{children}
			<span className="sr-only"> (opens in a new tab)</span>
		</a>
	);
}

function CardBody({
	card,
	href,
	inert,
	isSample,
}: {
	card: LinkCardData;
	href: string;
	inert: boolean;
	isSample: boolean;
}) {
	const [broken, setBroken] = useState(false);
	const layout = broken ? "text" : card.layout;
	const shown = layout === card.layout ? card : { ...card, layout };
	const large = layout === "large";
	return (
		<CardLink
			className={cn(
				"flex overflow-hidden rounded-2xl bg-tint text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
				large ? "flex-col" : "flex-row",
				inert ? "" : "hover:bg-tint-strong"
			)}
			href={href}
			inert={inert}
		>
			{layout === "text" ? null : (
				<CardPicture
					card={shown}
					isSample={isSample}
					onBroken={() => setBroken(true)}
				/>
			)}
			<CardText card={shown} large={large} />
		</CardLink>
	);
}

/**
 * The card for `url`, once the server has read the page. Nothing at all
 * when the page cannot be read or has nothing to show. `onRemove` adds the
 * composer's remove button; a card in the composer does not navigate.
 */
export function LinkCard({
	url,
	className,
	onRemove,
}: {
	url: string;
	className?: string;
	onRemove?: () => void;
}) {
	const query = useLinkCard(url);
	if (query.isError || (query.isSuccess && !query.data.card)) {
		return null;
	}
	const inert = Boolean(onRemove);
	return (
		<div className={cn("relative", className)} data-link-card="">
			<SkeletonOf
				data={query.data?.card}
				label="Loading the link preview"
				sample={SAMPLE_CARD}
			>
				{(card, isSample) => (
					<CardBody card={card} href={url} inert={inert} isSample={isSample} />
				)}
			</SkeletonOf>
			{onRemove && query.data?.card ? (
				<button
					aria-label={`Remove the preview of ${cardDomain(url) || "this link"}`}
					className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm outline-none after:absolute after:-inset-1.5 hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onRemove}
					// Keep the caret, and a phone's keyboard, where they are.
					onMouseDown={(event) => event.preventDefault()}
					type="button"
				>
					<XIcon aria-hidden="true" className="size-4" />
				</button>
			) : null}
		</div>
	);
}

function useDebounced<T>(value: T, ms: number): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const id = setTimeout(() => setDebounced(value), ms);
		return () => clearTimeout(id);
	}, [value, ms]);
	return debounced;
}

/** Wait after the last key before the draft's link is looked up. */
const DRAFT_DEBOUNCE_MS = 700;

/**
 * The link a draft's card would be for, as the server will pick it: the
 * draft is drawn by the same preview endpoint the editor uses, and the
 * first link of that HTML counts (cardLinkOf). Only asked once the text
 * looks like it holds an address.
 */
export function useDraftCardLink(text: string): string | null {
	const debounced = useDebounced(text, DRAFT_DEBOUNCE_MS);
	const wanted = mayHoldLink(debounced) ? debounced.trim() : "";
	const preview = useQuery({
		enabled: wanted.length > 0,
		queryFn: () =>
			api.post<{ html: string }>("/api/social/preview", { content: wanted }),
		// Keep the card up while the next draft is drawn: no flicker.
		placeholderData: (previous) => previous,
		queryKey: ["markdown-preview", "post", wanted],
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	if (!(wanted && mayHoldLink(text) && preview.data)) {
		return null;
	}
	return cardLinkOf(preview.data.html);
}

/**
 * A draft's card with its remove button. The author's choice is kept per
 * address: removing one card does not hide the card of another link.
 * `start`: the link whose card a post that is edited goes without.
 */
export function useDraftLinkCard(text: string, start: string | null = null) {
	const url = useDraftCardLink(text);
	const [removed, setRemoved] = useState<string | null>(start);
	const off = url !== null && url === removed;
	return {
		/** Send with the new post: false when the author removed the card. */
		choice: off ? { linkCard: false as const } : {},
		/** The author removed the card of the draft's link. */
		off,
		/** The composer's card (null without one). */
		preview:
			url && !off ? (
				<LinkCard
					className="pt-2"
					key={url}
					onRemove={() => setRemoved(url)}
					url={url}
				/>
			) : null,
		/** Forget the choice (after posting or cancelling). */
		reset: () => setRemoved(null),
		/** The link the card is for (null without one). */
		url,
	};
}
