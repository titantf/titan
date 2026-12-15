import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { UPDATE_NAME, UPDATE_SLUG } from "./legends-data";
import { TitanCrest } from "./legends-glyphs";
import "./legends.css";
import "./legends-story.css";
import "./legends-strip.css";

/**
 * A strip that points at the major update page (patch notes and similar).
 * `compact` fits a narrow column (the home page's right column): smaller
 * name, an arrow in place of "Read the story".
 */
export function LegendsBanner({ compact = false }: { compact?: boolean }) {
	return (
		<Link
			className={cn("rotl-strip", compact && "rotl-strip--compact")}
			href={`/${UPDATE_SLUG}` as Route}
		>
			<svg
				aria-hidden="true"
				className="rotl-strip-crest"
				viewBox="-60 -60 120 120"
			>
				<TitanCrest />
			</svg>
			<span className="rotl-strip-text">
				<span className="rotl-strip-kicker">Major update</span>
				<span className="rotl-strip-name">{UPDATE_NAME}</span>
			</span>
			<span className="rotl-strip-go">
				{compact ? null : "Read the story"}
				<ArrowRightIcon aria-hidden="true" className="size-4" />
			</span>
		</Link>
	);
}
