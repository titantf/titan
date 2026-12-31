import { cn } from "@hype/ui/lib/utils";

import { SPOILER_CLASSES, SpoilerHtml } from "@/components/site/spoiler-html";

/** The look of a forum post; the forum editor uses it too. */
export const forumMarkdownClassName = cn(
	"min-w-0 break-words text-sm leading-relaxed",
	"[&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-foreground",
	"[&_blockquote]:my-2 [&_blockquote]:border-border [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
	// Who a quoted reply is by (#1233): the link back to it.
	"[&_blockquote_a[href*='/reply/']]:font-medium [&_blockquote_a[href*='/reply/']]:text-foreground [&_blockquote_a[href*='/reply/']]:no-underline [&_blockquote_a[href*='/reply/']]:hover:underline",
	"[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]",
	"[&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0",
	"[&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:font-semibold [&_h1]:text-xl",
	"[&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:font-semibold [&_h2]:text-lg",
	"[&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:font-semibold [&_h3]:text-base",
	"[&_h4,&_h5,&_h6]:mt-3 [&_h4,&_h5,&_h6]:mb-1 [&_h4,&_h5,&_h6]:font-semibold",
	"[&_hr]:my-4 [&_hr]:border-border",
	"[&_iframe]:my-2 [&_iframe]:aspect-video [&_iframe]:w-full [&_iframe]:max-w-xl [&_iframe]:rounded-md",
	"[&_img]:my-1 [&_img]:inline-block [&_img]:max-h-96 [&_img]:max-w-full [&_img]:rounded",
	"[&_img.fm-emote]:my-0 [&_img.fm-emote]:size-6 [&_img.fm-emote]:align-text-bottom",
	"[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
	"[&_p]:my-1.5",
	// A wide table scrolls in itself, not the page (phones).
	"[&_table]:my-2 [&_table]:block [&_table]:overflow-x-auto [&_table]:text-left [&_td]:border-t [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1",
	"[&_.fm-center]:block [&_.fm-center]:text-center",
	"[&_.fm-color-blue]:text-blue-700 dark:[&_.fm-color-blue]:text-blue-500 [&_.fm-color-dark]:text-neutral-800 dark:[&_.fm-color-dark]:text-neutral-400 [&_.fm-color-green]:text-green-700 dark:[&_.fm-color-green]:text-green-500 [&_.fm-color-light]:text-muted-foreground dark:[&_.fm-color-light]:text-neutral-200 [&_.fm-color-orange]:text-orange-700 dark:[&_.fm-color-orange]:text-orange-500 [&_.fm-color-red]:text-red-700 dark:[&_.fm-color-red]:text-red-500"
);

/** The formatter's spoilers as the button that `SpoilerHtml` opens. */
const openableSpoilers = (html: string): string =>
	html.replaceAll(
		'<span class="fm-spoiler">',
		'<span class="spoiler" role="button" tabindex="0" aria-expanded="false">'
	);

/**
 * Renders HTML produced by the server's forum formatter (allow-list sanitized
 * with sanitize-html in services/forum/format.ts — safe to inject).
 * Styles the custom hotbar markup (fm-* classes) and basic typography.
 * Pictures open in the site's image viewer, spoilers on a press.
 */
export function ForumMarkdown({
	html,
	className,
}: {
	html: string;
	className?: string;
}) {
	return (
		<SpoilerHtml
			className={cn(forumMarkdownClassName, SPOILER_CLASSES, className)}
			html={openableSpoilers(html)}
		/>
	);
}
