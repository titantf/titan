import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { UPDATE_NAME, UPDATE_SLUG } from "./legends-data";
import { TitanCrest } from "./legends-glyphs";
import "./legends.css";
import "./legends-story.css";
import "./legends-strip.css";

/** A strip that points at the major update page (patch notes and similar). */
export function LegendsBanner() {
	return (
		<Link className="rotl-strip" href={`/${UPDATE_SLUG}` as Route}>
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
				Read the story
				<ArrowRightIcon aria-hidden="true" className="size-4" />
			</span>
		</Link>
	);
}
