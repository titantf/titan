"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	type ReactNode,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";

import { useVideoLinkCards } from "@/components/site/video-link-cards";
import { isSubmitEnter } from "@/lib/keys";
import { videoFacades } from "@/lib/video-facade";

import {
	createViewerHandle,
	MediaViewer,
	type ViewerItem,
	ViewerOrigin,
} from "./media-viewer";

/** Emotes, icons and linked pictures stay as they are: only pictures open. */
const SKIP = "img.emote, img.fm-emote, a img";
/** Smaller than this on both sides is an icon, not a picture. */
const ICON = 64;
/** Pictures that end in a file name say nothing as a caption. */
const FILE_NAME = /\.(?:avif|gif|jpe?g|png|webp)$/i;
const HIDDEN_SPOILER = '.spoiler:not([aria-expanded="true"])';
/**
 * The old site's editor wrote `![image description](url "image title")` for
 * every picture, and many legacy posts kept that stock text. It names
 * nothing, so it is never shown as a caption, alt text or tooltip.
 */
const STOCK_TEXT =
	/^(?:image(?: description| title)?|picture|photo|screenshot|img)$/i;

/**
 * A picture whose file is gone (many legacy posts link Discord uploads that
 * expired): it finished loading with no pixels. A lazy picture that has not
 * started loading is not complete, so it never counts as gone.
 */
export function isGonePicture(img: {
	complete: boolean;
	naturalWidth: number;
	getAttribute: (name: string) => string | null;
}): boolean {
	return (
		img.complete && img.naturalWidth === 0 && Boolean(img.getAttribute("src"))
	);
}

/** The emote classes of both formatters, and the name in their `:code:` alt. */
const EMOTE_CLASSES = ["emote", "fm-emote"];
const EMOTE_CODE = /^:([^:\s]{1,64}):$/;
const WHITESPACE_RE = /\s+/;

/**
 * The name of an emote picture, or "" for any other picture. An emote whose
 * file is gone (many old emotes link expired uploads) shows its name instead
 * of the raw `:code:`, as the API does for an emote that no longer exists.
 */
export function goneEmoteText(img: { alt: string; className: string }): string {
	const isEmote = img.className
		.split(WHITESPACE_RE)
		.some((name) => EMOTE_CLASSES.includes(name));
	return isEmote ? (EMOTE_CODE.exec(img.alt)?.[1] ?? "") : "";
}

/**
 * A gone picture leaves the post, with its figure when nothing else is in it.
 * A gone emote becomes its name, in italics.
 */
function hideGone(img: HTMLImageElement) {
	const name = goneEmoteText(img);
	if (name && img.parentNode) {
		const text = img.ownerDocument.createElement("em");
		text.textContent = name;
		img.replaceWith(text);
		return;
	}
	img.dataset.gone = "";
	img.hidden = true;
	const figure = img.closest("figure");
	if (figure && !figure.querySelector("img:not([data-gone])")) {
		figure.hidden = true;
	}
}

/** Pictures that fail now or later leave the post and the viewer's pages. */
function watchGonePictures(node: HTMLElement): () => void {
	const onError = (event: Event) => {
		if (event.target instanceof HTMLImageElement) {
			hideGone(event.target);
		}
	};
	node.addEventListener("error", onError, true);
	for (const img of Array.from(node.querySelectorAll("img"))) {
		if (isGonePicture(img)) {
			// decode() also rejects a picture with no file, and passes an
			// SVG that only has no size of its own.
			img.decode().catch(() => hideGone(img));
		}
	}
	return () => node.removeEventListener("error", onError, true);
}

/** Makes a picture a button that opens the viewer. */
function markPicture(img: HTMLImageElement) {
	img.dataset.viewer = "";
	// Stock editor text says nothing: drop it from alt and tooltip.
	if (img.alt && !ownPictureText(img.alt)) {
		img.alt = "";
	}
	if (img.title && !ownPictureText(img.title)) {
		img.removeAttribute("title");
	}
	if (!(img.alt || img.hasAttribute("aria-label"))) {
		img.setAttribute("aria-label", "Open picture");
	}
	img.setAttribute("role", "button");
	if (!img.hasAttribute("tabindex")) {
		img.tabIndex = 0;
	}
}

/** Text an author wrote for a picture, or "" for the editor's stock text. */
export function ownPictureText(text: string | null | undefined): string {
	const value = text?.trim() ?? "";
	return STOCK_TEXT.test(value) ? "" : value;
}

/** The look of a picture in post HTML that opens the viewer. */
export const VIEWABLE_IMAGE_CLASSES = cn(
	"[&_img[data-viewer]]:cursor-zoom-in [&_img[data-viewer]]:transition-transform [&_img[data-viewer]]:duration-200 [&_img[data-viewer]]:ease-out",
	"[&_img[data-viewer]:hover]:scale-[1.02] motion-reduce:[&_img[data-viewer]:hover]:scale-100",
	"[&_img[data-viewer]:focus-visible]:outline-2 [&_img[data-viewer]:focus-visible]:outline-ring [&_img[data-viewer]:focus-visible]:outline-offset-2"
);

function isPicture(img: HTMLImageElement): boolean {
	if (img.matches(SKIP) || "gone" in img.dataset) {
		return false;
	}
	const width = img.naturalWidth || Number(img.getAttribute("width"));
	const height = img.naturalHeight || Number(img.getAttribute("height"));
	return !(width && height && width < ICON && height < ICON);
}

function captionOf(img: HTMLImageElement): string | undefined {
	const figure = img.closest("figure")?.querySelector("figcaption");
	const text = ownPictureText(figure?.textContent) || ownPictureText(img.alt);
	return text && !FILE_NAME.test(text) ? text : undefined;
}

/** A picture's id in the viewer, given when the HTML is marked. */
const idOf = (img: HTMLImageElement) => img.dataset.viewerId ?? "";

function toItem(img: HTMLImageElement): ViewerItem {
	return {
		id: idOf(img),
		src: img.currentSrc || img.src,
		width: img.naturalWidth || undefined,
		height: img.naturalHeight || undefined,
		alt: ownPictureText(img.alt),
		caption: captionOf(img),
	};
}

/**
 * Pictures in server HTML (`root`) open in the site's image viewer, on a
 * click or on Enter or Space, with the other pictures of the same HTML to
 * page through. A picture in a hidden spoiler only reveals it. Each picture
 * is the viewer's origin for its page, so it grows into the viewer on open
 * and back on close (ramka's morph). Returns the viewer to render next to
 * the HTML (nothing for HTML without pictures).
 */
export function useHtmlImageViewer(
	root: RefObject<HTMLElement | null>,
	html: string
): ReactNode {
	// The marked pictures: each is where its page opens from.
	const [origins, setOrigins] = useState<HTMLImageElement[]>([]);
	const [shown, setShown] = useState<ViewerItem[]>([]);
	const [open, setOpen] = useState(false);
	const [value, setValue] = useState<string | undefined>();
	const [handle] = useState(createViewerHandle);
	// The pictures in the viewer by id, to give focus back to on close.
	const shownImages = useRef(new Map<string, HTMLImageElement>());

	useEffect(() => {
		const node = root.current;
		if (!(node && html)) {
			return;
		}
		const pictures = () =>
			Array.from(node.querySelectorAll("img")).filter(isPicture);
		const stopWatching = watchGonePictures(node);
		const marked = pictures();
		marked.forEach((img, index) => {
			markPicture(img);
			img.dataset.viewerId = `picture-${index}`;
		});
		setOrigins(marked);
		const openAt = (img: HTMLImageElement): boolean => {
			const all = pictures().filter(
				(each) => idOf(each) && !each.closest(HIDDEN_SPOILER)
			);
			if (!all.includes(img)) {
				return false;
			}
			const images = new Map<string, HTMLImageElement>();
			const items = all.map((each) => {
				const item = toItem(each);
				images.set(item.id, each);
				return item;
			});
			shownImages.current = images;
			// The viewer has this page before ramka opens it from its picture.
			flushSync(() => {
				setShown(items);
				setValue(idOf(img));
			});
			handle.open(idOf(img));
			return true;
		};
		const pictureAt = (target: EventTarget | null) =>
			target instanceof HTMLImageElement && "viewer" in target.dataset
				? target
				: null;
		const onClick = (event: MouseEvent) => {
			const img = pictureAt(event.target);
			if (img && !event.defaultPrevented && openAt(img)) {
				// Not a click on the spoiler around it (site/spoiler-html).
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			const img = pictureAt(event.target);
			if ((isSubmitEnter(event) || event.key === " ") && img && openAt(img)) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		};
		node.addEventListener("click", onClick);
		node.addEventListener("keydown", onKeyDown);
		return () => {
			stopWatching();
			node.removeEventListener("click", onClick);
			node.removeEventListener("keydown", onKeyDown);
			setOrigins([]);
		};
	}, [root, html, handle]);

	if (origins.length === 0) {
		return null;
	}
	return (
		<MediaViewer
			handle={handle}
			items={shown}
			onOpenChange={setOpen}
			onValueChange={setValue}
			open={open}
			returnFocus={(id) => (id ? shownImages.current.get(id) : undefined)}
			value={value}
		>
			{origins.map((img) => (
				<ViewerOrigin itemId={idOf(img)} key={idOf(img)} picture={img} />
			))}
		</MediaViewer>
	);
}

/**
 * Server-sanitized HTML whose pictures open in the image viewer, for HTML
 * without spoilers (the forum's formatter; site/spoiler-html has both).
 */
export function ViewableHtml({
	html,
	className,
}: {
	/** HTML that the API already sanitized. Never pass raw user input. */
	html: string;
	className?: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const viewer = useHtmlImageViewer(ref, html);
	useVideoLinkCards(ref, html);
	return (
		<>
			<div
				className={cn(VIEWABLE_IMAGE_CLASSES, className)}
				// biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by the API (allow-list) before it gets here
				dangerouslySetInnerHTML={{ __html: videoFacades(html) }}
				ref={ref}
			/>
			{viewer}
		</>
	);
}
