import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { MAPS_BOT, TF2_BOT } from "./sample-news";

export type PreviewView = "admin" | "feed" | "profile" | "settings";

export interface PreviewTarget {
	bot?: string;
	state: string;
	view: PreviewView;
}

/** The address of one state of the preview page. */
export const previewHref = ({ view, state, bot }: PreviewTarget): Route =>
	`/rss-bots-preview?view=${view}&state=${state}${bot ? `&bot=${bot}` : ""}` as Route;

const VIEWS: { label: string; value: PreviewView }[] = [
	{ label: "Feed", value: "feed" },
	{ label: "Bot profile", value: "profile" },
	{ label: "Settings", value: "settings" },
	{ label: "Admin: feeds", value: "admin" },
];

type StateLink = { label: string } & Omit<PreviewTarget, "view">;

/** Every state a view can show; the first is its default. */
export const PREVIEW_STATES: Record<PreviewView, StateLink[]> = {
	admin: [
		{ label: "Five feeds", state: "busy" },
		{ label: "No feeds", state: "empty" },
		{ label: "Loading", state: "loading" },
		{ label: "Error", state: "error" },
	],
	feed: [
		{ label: "With news", state: "busy" },
		{ label: "One bot muted", state: "muted" },
		{ label: "News hidden", state: "hidden" },
		{ label: "No bot posts yet", state: "no-news" },
		{ label: "Signed out", state: "signed-out" },
	],
	profile: [
		{ bot: TF2_BOT.slug, label: "Active bot", state: "busy" },
		{ bot: MAPS_BOT.slug, label: "Paused, no picture", state: "busy" },
		{ bot: TF2_BOT.slug, label: "Muted by you", state: "muted" },
		{ bot: MAPS_BOT.slug, label: "No posts yet", state: "no-news" },
		{ bot: TF2_BOT.slug, label: "Signed out", state: "signed-out" },
	],
	settings: [
		{ label: "Nothing muted", state: "busy" },
		{ label: "One bot muted", state: "muted" },
		{ label: "News hidden", state: "hidden" },
	],
};

const pill = (active: boolean) =>
	cn(
		"focus-visible:ring-ring rounded-full px-3 py-1 transition-colors outline-none focus-visible:ring-2",
		active
			? "bg-foreground text-background font-semibold"
			: "text-muted-foreground hover:bg-muted hover:text-foreground"
	);

/** The preview page's own switcher: which part, and which state of it. */
export function PreviewNav({ view, state, bot }: PreviewTarget) {
	return (
		<nav
			aria-label="Preview"
			className="space-y-1 px-4 text-sm"
			data-preview-nav=""
		>
			<div className="flex flex-wrap items-center gap-1">
				<span className="font-display mr-1 font-extrabold uppercase">
					News bots preview
				</span>
				{VIEWS.map((v) => (
					<Link
						aria-current={v.value === view ? "page" : undefined}
						className={pill(v.value === view)}
						href={previewHref({
							...PREVIEW_STATES[v.value][0],
							view: v.value,
						} as PreviewTarget)}
						key={v.value}
					>
						{v.label}
					</Link>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-1 text-xs">
				<span className="text-muted-foreground mr-1">State</span>
				{PREVIEW_STATES[view].map((s) => {
					const active = s.state === state && (s.bot ?? bot) === bot;
					return (
						<Link
							aria-current={active ? "true" : undefined}
							className={pill(active)}
							href={previewHref({ ...s, view })}
							key={s.label}
						>
							{s.label}
						</Link>
					);
				})}
			</div>
		</nav>
	);
}
