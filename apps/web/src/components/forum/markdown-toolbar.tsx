"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { Kbd } from "@hype/ui/components/kbd";
import { Toolbar, ToolbarButton } from "@hype/ui/components/toolbar";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import {
	AlignCenterIcon,
	AtSignIcon,
	BoldIcon,
	CodeIcon,
	EyeOffIcon,
	FileCode2Icon,
	HeadingIcon,
	ImageIcon,
	ItalicIcon,
	LinkIcon,
	ListIcon,
	ListOrderedIcon,
	MessageSquareIcon,
	MinusIcon,
	PackageIcon,
	PaletteIcon,
	PlusIcon,
	QuoteIcon,
	SmileIcon,
	VideoIcon,
} from "lucide-react";
import {
	lazy,
	type ReactElement,
	type ReactNode,
	useSyncExternalStore,
} from "react";
import { EmotePicker, emoteAsText } from "@/components/chat/emote-picker";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import type { RichEditorHandle } from "@/components/core/rich-editor";
import { PicturePopover } from "@/components/core/rich-editor/picture-popover";
import { UrlPopover } from "@/components/core/rich-editor/url-popover";
import { useItemInsert } from "@/components/social/item-tool";
import { usePageInsert } from "@/components/social/page-tool";

const TOOL_CLASS = buttonVariants({ size: "icon-xs", variant: "ghost" });

/** Marks the link tool, which Ctrl or ⌘ + K in the text presses (#415). */
export const LINK_TOOL = "data-link-tool";

const APPLE = /mac|iphone|ipad|ipod/i;
const noSubscribe = () => () => undefined;

/** "⌘" on Apple systems, "Ctrl" elsewhere; null while server rendering. */
function useModKey(): string | null {
	return useSyncExternalStore(
		noSubscribe,
		() => {
			const nav = navigator as Navigator & {
				userAgentData?: { platform?: string };
			};
			return APPLE.test(nav.userAgentData?.platform ?? nav.platform)
				? "⌘"
				: "Ctrl";
		},
		() => null
	);
}

/** A tool's name and, when it has one, its key, as its tooltip shows them. */
function ToolTip({ label, keys }: { label: string; keys?: string }) {
	const mod = useModKey();
	return (
		<TooltipContent>
			{label}
			{keys && mod ? (
				<Kbd>{mod === "⌘" ? `⌘${keys}` : `Ctrl ${keys}`}</Kbd>
			) : null}
		</TooltipContent>
	);
}

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/* The hotbar's menus load on their first press. */
const loadMenus = () => import("./markdown-menus");
const preloadMenus = preloadChunk(loadMenus);
const HeadersMenu = lazy(() =>
	loadMenus().then((m) => ({ default: m.HeadersMenu }))
);
const ColorsMenu = lazy(() =>
	loadMenus().then((m) => ({ default: m.ColorsMenu }))
);

/** A toolbar button as the hotbar draws it. */
const toolTrigger = (label: string) => (
	<ToolbarButton aria-label={label} className={TOOL_CLASS} type="button" />
);

/** A hotbar button whose menu or popover is in the markdown-menus chunk. */
function LazyTool({
	label,
	icon,
	popup,
}: {
	label: string;
	icon: ReactNode;
	/** The loaded menu or popover, drawn around the same `trigger`. */
	popup: (trigger: ReactElement) => ReactNode;
}) {
	const trigger = toolTrigger(label);
	return (
		<LazyMenu popup={popup(trigger)} preload={preloadMenus} trigger={trigger}>
			{icon}
		</LazyMenu>
	);
}

function ToolButton({
	label,
	keys,
	expanded,
	onClick,
	children,
}: {
	label: string;
	/** Whether the dialog it opens is open, for a tool that has one. */
	expanded?: boolean;
	/** The letter that, with Ctrl or ⌘, does the same in the text. */
	keys?: string;
	onClick?: () => void;
	children: ReactNode;
}) {
	const shortcut = keys ? `Control+${keys} Meta+${keys}` : undefined;
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<ToolbarButton
						aria-expanded={expanded}
						aria-haspopup={expanded === undefined ? undefined : "dialog"}
						aria-keyshortcuts={shortcut}
						aria-label={label}
						className={TOOL_CLASS}
						onClick={onClick}
						// Keep the caret in the text while a tool is pressed.
						onMouseDown={(event) => event.preventDefault()}
						type="button"
					/>
				}
			>
				{children}
			</TooltipTrigger>
			<ToolTip keys={keys} label={label} />
		</Tooltip>
	);
}

/**
 * The forum's legacy hotbar (load_markdown.php) over the rich editor:
 * headers, bold, italic, colours, center, link, image, video, thread and item
 * embeds, lists, code, quote, spoiler, separator, emotes and mentions. Every
 * tool acts on `editor` once it is ready.
 */
export function MarkdownToolbar({
	editor,
}: {
	editor: RichEditorHandle | null;
}) {
	const wrap = (before: string, after: string, fallback: string) =>
		editor?.wrapText(before, after, fallback);
	const insert = (text: string) => editor?.insertText(text);
	const items = useItemInsert(editor);
	const pages = usePageInsert(editor);
	return (
		// One Tab stop for the whole hotbar (arrow keys move inside it),
		// so the text is not ~20 Tab presses away.
		<Toolbar aria-label="Formatting">
			<LazyTool
				icon={<HeadingIcon />}
				label="Headers"
				popup={(trigger) => (
					<HeadersMenu
						icon={<HeadingIcon />}
						onPick={(n) => editor?.toggleHeading(n as HeadingLevel)}
						trigger={trigger}
					/>
				)}
			/>
			<ToolButton
				keys="B"
				label="Bold"
				onClick={() => editor?.toggleMark("bold")}
			>
				<BoldIcon />
			</ToolButton>
			<ToolButton
				keys="I"
				label="Italic"
				onClick={() => editor?.toggleMark("italic")}
			>
				<ItalicIcon />
			</ToolButton>
			<LazyTool
				icon={<PaletteIcon />}
				label="Colours"
				popup={(trigger) => (
					<ColorsMenu
						icon={<PaletteIcon />}
						onPick={(c) => wrap(`[color: ${c}]`, "[/color]", "text")}
						trigger={trigger}
					/>
				)}
			/>
			<ToolButton
				label="Center"
				onClick={() => wrap("[center]", "[/center]", "text")}
			>
				<AlignCenterIcon />
			</ToolButton>
			<Tooltip>
				<UrlPopover
					action="Add link"
					label="Link address"
					onPick={(url) => editor?.insertLink(url)}
					trigger={
						<TooltipTrigger
							render={
								<ToolbarButton
									aria-keyshortcuts="Control+K Meta+K"
									aria-label="Link"
									className={TOOL_CLASS}
									data-link-tool=""
									type="button"
								/>
							}
						/>
					}
				>
					<LinkIcon />
				</UrlPopover>
				<ToolTip keys="K" label="Link" />
			</Tooltip>
			<PicturePopover
				onPick={(url) => editor?.insertImage(url)}
				trigger={toolTrigger("Image")}
			>
				<ImageIcon />
			</PicturePopover>
			<ToolButton
				label="YouTube video"
				onClick={() => wrap("[video]", "[/video]", "https://youtu.be/")}
			>
				<VideoIcon />
			</ToolButton>
			<ToolButton label="Embed thread" onClick={() => insert("!thread ")}>
				<MessageSquareIcon />
			</ToolButton>
			{items ? (
				<>
					<ToolButton
						expanded={items.open}
						label="Embed item"
						onClick={items.show}
					>
						<PackageIcon />
					</ToolButton>
					{items.picker}
				</>
			) : null}
			<ToolButton expanded={pages.open} label="Add a page" onClick={pages.show}>
				<PlusIcon />
			</ToolButton>
			{pages.picker}
			<ToolButton label="List" onClick={() => editor?.toggleList("disc")}>
				<ListIcon />
			</ToolButton>
			<ToolButton
				label="Numbered list"
				onClick={() => editor?.toggleList("decimal")}
			>
				<ListOrderedIcon />
			</ToolButton>
			<ToolButton
				keys="E"
				label="Inline code"
				onClick={() => editor?.toggleMark("code")}
			>
				<CodeIcon />
			</ToolButton>
			<ToolButton label="Code block" onClick={() => editor?.toggleCodeBlock()}>
				<FileCode2Icon />
			</ToolButton>
			<ToolButton label="Quote" onClick={() => editor?.toggleQuote()}>
				<QuoteIcon />
			</ToolButton>
			<ToolButton
				label="Spoiler"
				onClick={() => wrap("[spoiler]", "[/spoiler]", "spoiler")}
			>
				<EyeOffIcon />
			</ToolButton>
			<ToolButton label="Separator" onClick={() => editor?.insertRule()}>
				<MinusIcon />
			</ToolButton>
			<EmotePicker
				onPick={(e) => insert(emoteAsText(e))}
				trigger={toolTrigger("Emotes and emoji")}
			>
				<SmileIcon />
			</EmotePicker>
			{/* The same @ picker as typing `@` in the text (#770). */}
			<ToolButton label="Mention player" onClick={() => editor?.startMention()}>
				<AtSignIcon />
			</ToolButton>
		</Toolbar>
	);
}
