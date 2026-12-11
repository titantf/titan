import { cn } from "@hype/ui/lib/utils";
import { SPOILER_CLASSES, SpoilerHtml } from "./spoiler-html";

/** The shared typography of user content; the rich editor uses it too. */
export const proseClassName = (size: "sm" | "base" = "sm") =>
	cn(
		"prose dark:prose-invert max-w-none break-words",
		size === "sm" && "prose-sm",
		"prose-headings:font-semibold prose-headings:tracking-tight",
		"prose-img:rounded-xl prose-a:text-brand-text prose-a:underline-offset-4",
		"prose-pre:border prose-pre:bg-muted prose-pre:text-foreground",
		"prose-code:before:content-none prose-code:after:content-none"
	);

/**
 * Renders server-sanitized HTML (API `renderMarkdown` / package formatters)
 * with the shared typography (links in the brand colour). Use this for every user/staff
 * content body instead of package-local typography classes. Spoilers open on
 * click or Enter / Space (./spoiler-html).
 */
export function Prose({
	html,
	className,
	size = "sm",
}: {
	/** HTML that the API already sanitized. Never pass raw user input. */
	html: string;
	className?: string;
	size?: "sm" | "base";
}) {
	return (
		<SpoilerHtml
			className={cn(
				proseClassName(size),
				"[&_.embed]:aspect-video [&_.embed_iframe]:size-full [&_iframe]:rounded-md",
				// [color: x] of legacy posts (the rich-text dialect, see RichText)
				"[&_.text-danger]:text-destructive [&_.text-dark]:text-foreground [&_.text-info]:text-blue-500 [&_.text-light]:text-muted-foreground",
				SPOILER_CLASSES,
				className
			)}
			html={html}
		/>
	);
}
