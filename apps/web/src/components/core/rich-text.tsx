import { cn } from "@hype/ui/lib/utils";
import { SPOILER_CLASSES, SpoilerHtml } from "@/components/site/spoiler-html";

/**
 * Renders HTML produced by the server formatter (`/api/core/format/preview`,
 * sanitized with an allow-list on the server). Never pass client-built HTML.
 */
export function RichText({
	html,
	className,
}: {
	html: string;
	className?: string;
}) {
	return (
		<SpoilerHtml
			className={cn(
				"space-y-2 text-sm leading-relaxed [&_.embed]:aspect-video [&_.embed_iframe]:size-full [&_.embed_iframe]:rounded-md [&_.text-center]:text-center [&_.text-danger]:text-destructive [&_.text-dark]:text-foreground [&_.text-info]:text-blue-700 dark:[&_.text-info]:text-blue-500 [&_.text-light]:text-muted-foreground [&_.text-success]:text-success [&_.text-warning]:text-warning [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_h1]:font-semibold [&_h1]:text-lg [&_h2]:font-semibold [&_h3]:font-medium [&_img]:max-h-80 [&_img]:rounded-md [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-5",
				SPOILER_CLASSES,
				className
			)}
			html={html}
		/>
	);
}
