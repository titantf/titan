"use client";

import { buttonVariants } from "@hype/ui/components/button";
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
	QuoteIcon,
	SmileIcon,
	VideoIcon,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import type { RichEditorHandle } from "@/components/core/rich-editor";
import { UrlPopover } from "@/components/core/rich-editor/url-popover";

import { EmotePicker } from "./emote-picker";

const TOOL_CLASS = buttonVariants({ size: "icon-xs", variant: "ghost" });

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/* The hotbar's menus and mention search load on their first press. */
const loadMenus = () => import("./markdown-menus");
const preloadMenus = preloadChunk(loadMenus);
const HeadersMenu = lazy(() =>
	loadMenus().then((m) => ({ default: m.HeadersMenu }))
);
const ColorsMenu = lazy(() =>
	loadMenus().then((m) => ({ default: m.ColorsMenu }))
);
const MentionSearch = lazy(() =>
	loadMenus().then((m) => ({ default: m.MentionSearch }))
);

/** A toolbar button as the hotbar draws it. */
const toolTrigger = (label: string) => (
	<ToolbarButton aria-label={label} className={TOOL_CLASS} type="button" />
);

/** A hotbar button whose menu or popover is in the markdown-menus chunk. */
function LazyTool({
	label,
	icon,
	haspopup,
	popup,
}: {
	label: string;
	icon: ReactNode;
	haspopup?: "dialog";
	/** The loaded menu or popover, drawn around the same `trigger`. */
	popup: (trigger: ReactElement) => ReactNode;
}) {
	const trigger = toolTrigger(label);
	return (
		<LazyMenu
			haspopup={haspopup}
			popup={popup(trigger)}
			preload={preloadMenus}
			trigger={trigger}
		>
			{icon}
		</LazyMenu>
	);
}

function ToolButton({
	label,
	onClick,
	children,
}: {
	label: string;
	onClick?: () => void;
	children: ReactNode;
}) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<ToolbarButton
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
			<TooltipContent>{label}</TooltipContent>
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
			<ToolButton label="Bold" onClick={() => editor?.toggleMark("bold")}>
				<BoldIcon />
			</ToolButton>
			<ToolButton label="Italic" onClick={() => editor?.toggleMark("italic")}>
				<ItalicIcon />
			</ToolButton>
			<LazyTool
				icon={<PaletteIcon />}
				label="Colors"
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
			<UrlPopover
				action="Add link"
				label="Link address"
				onPick={(url) => editor?.insertLink(url)}
				trigger={toolTrigger("Link")}
			>
				<LinkIcon />
			</UrlPopover>
			<UrlPopover
				action="Add image"
				label="Image address"
				onPick={(url) => editor?.insertImage(url)}
				trigger={toolTrigger("Image")}
			>
				<ImageIcon />
			</UrlPopover>
			<ToolButton
				label="YouTube video"
				onClick={() => wrap("[video]", "[/video]", "https://youtu.be/")}
			>
				<VideoIcon />
			</ToolButton>
			<ToolButton label="Embed thread" onClick={() => insert("!thread ")}>
				<MessageSquareIcon />
			</ToolButton>
			<ToolButton label="Embed item" onClick={() => insert("!item ")}>
				<PackageIcon />
			</ToolButton>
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
				onPick={(e) => insert(`:${e.name}: `)}
				trigger={toolTrigger("Emotes")}
			>
				<SmileIcon />
			</EmotePicker>
			<LazyTool
				haspopup="dialog"
				icon={<AtSignIcon />}
				label="Mention user"
				popup={(trigger) => (
					<MentionSearch
						icon={<AtSignIcon />}
						onPick={(s) => insert(`@${s.token} `)}
						trigger={trigger}
					/>
				)}
			/>
		</Toolbar>
	);
}
