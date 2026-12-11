import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type {
	PreviewState,
	PreviewView,
} from "@/components/guilds-hq/guilds-hq-preview";
import { GuildsHqPreview } from "@/components/guilds-hq/guilds-hq-preview";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Guilds HQ preview",
};

const HOUR_MS = 3_600_000;
const VIEW_IDS: PreviewView[] = ["hq", "board", "results", "join", "banners"];
const STATE_IDS: PreviewState[] = [
	"member",
	"officer",
	"gold",
	"bad",
	"ended",
	"new",
	"none",
	"signed-out",
];

/** The view a state opens on, and the views that make no sense for it. */
function resolveView(view: PreviewView | undefined, state: PreviewState) {
	const outside = state === "none" || state === "signed-out";
	let fallback: PreviewView = "hq";
	if (outside) {
		fallback = "join";
	} else if (state === "ended") {
		fallback = "results";
	}
	if (!view) {
		return fallback;
	}
	const wrong =
		(outside && (view === "hq" || view === "results")) ||
		(state === "ended" && view === "hq");
	return wrong ? fallback : view;
}

/**
 * Dev only: the guild fun layer on sample data (no API call), for
 * screenshots and design review. `?view=hq|board|results|join|banners` and
 * `?state=member|officer|gold|bad|ended|new|none|signed-out`. Production
 * answers 404.
 */
export default async function GuildsHqPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ state?: string; view?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const params = await searchParams;
	const state = STATE_IDS.find((s) => s === params.state) ?? "member";
	const view = resolveView(
		VIEW_IDS.find((v) => v === params.view),
		state
	);
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
	return (
		<GuildsHqPreview
			key={`${view}-${state}`}
			now={now}
			state={state}
			view={view}
		/>
	);
}
