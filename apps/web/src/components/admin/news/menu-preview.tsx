import { TriangleAlertIcon } from "lucide-react";

import { menuLines, overflowWarning } from "./menu-lines";

/**
 * The message the way the in-game menu lays it out: a narrow column, one menu
 * line per typed line. The end of a line that is too long is marked, and a
 * sentence under the block says which lines and what to do.
 */
export function MenuPreview({ body, title }: { body: string; title: string }) {
	const lines = menuLines(body);
	const warning = overflowWarning(lines);
	return (
		<div className="space-y-1.5">
			<p className="text-sm font-medium">In-game preview</p>
			<div className="bg-tint overflow-hidden rounded-lg p-3">
				{/* 40ch = IN_GAME_NEWS_LINE_WIDTH characters of the UI font. */}
				<div className="w-[40ch] max-w-full text-sm leading-snug">
					<p className="font-semibold break-words">{title.trim() || "Title"}</p>
					{body ? (
						lines.map((line) => (
							<p
								className="min-h-[1.375em] break-words whitespace-pre-wrap"
								key={line.number}
							>
								{line.shown}
								{line.cut ? (
									<span className="bg-warning/16 text-warning rounded-sm">
										<span className="sr-only"> (may be cut off: </span>
										{line.cut}
										<span className="sr-only">)</span>
									</span>
								) : null}
							</p>
						))
					) : (
						<p className="text-muted-foreground">
							The message shows here as players see it.
						</p>
					)}
				</div>
			</div>
			{warning ? (
				<p
					className="text-warning flex items-start gap-1.5 text-xs"
					role="status"
				>
					<TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
					{warning}
				</p>
			) : null}
		</div>
	);
}
