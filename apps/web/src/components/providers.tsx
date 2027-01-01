"use client";

import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { CSPProvider } from "@hype/ui/components/csp-provider";
import { TooltipProvider } from "@hype/ui/components/tooltip-provider";
import {
	MutationCache,
	QueryCache,
	QueryClient,
	QueryClientProvider,
	timeoutManager,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { lazy, type ReactNode, useRef, useState } from "react";

import { FEATURE_SWITCHES_QUERY_KEY } from "@/hooks/use-feature-switches";
import { errorMessage, isUnauthorized } from "@/lib/api-client";
import { leaveForBanned } from "@/lib/ban-lockout";
import { FULL_SIGN_IN_LINE, needsFullSignIn } from "@/lib/full-sign-in";
import { setItemSlots } from "@/lib/item-slots";
import { holdPage } from "@/lib/left-account";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { goWithoutPart } from "@/lib/missing-part";
import { optionalPart, setGoWithout } from "@/lib/optional-part";
import { keepAnswerAges } from "@/lib/page-answer";
import {
	type ErrorEffects,
	mutationErrorEffects,
	queryRetryDelay,
	shouldRetryQuery,
} from "@/lib/query-policy";
import { serverTimers, sharedTimers } from "@/lib/query-timers";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import type { Me } from "@/lib/types";
import { pickedZone, setViewerZone } from "@/lib/zone";

import { AgeGate } from "./age/age-gate";
import { BanGate } from "./core/ban-gate";
import { FlairViewerStyle } from "./flair/viewer-style";
import { LiveProvider } from "./live/live-provider";
import { ThemeProvider } from "./theme-provider";

// The timers of every query on the page, shared (#1459). Set before the first
// query client is made. The server starts none that outlives a page (#3196).
if (typeof window === "undefined") {
	timeoutManager.setTimeoutProvider(serverTimers);
} else {
	timeoutManager.setTimeoutProvider(sharedTimers());
}

// The parts below that the page works without: when the file of one does not
// load, the page stays and only that part is missing (#3456). Without the
// toasts an action says less, and without "Confirm it's you" a staff action
// shows its refusal: both are better than no page.
setGoWithout(goWithoutPart);

/*
 * Sonner is a chunk of its own, mounted after hydration: an empty, fixed
 * region with nothing to server-render, and toasts created before it mounts
 * are replayed when it subscribes. lib/toast.ts loads Sonner on first use.
 */
const Toaster = dynamic(
	() =>
		optionalPart(import("@hype/ui/components/sonner").then((m) => m.Toaster)),
	{ ssr: false }
);

/*
 * The item and profile hover cards are chunks of their own as well, mounted
 * after hydration: neither draws anything until a hover, focus or long press
 * opens it, and the item card (pictures, effects, chat and sound previews)
 * with the popup positioning code was a large part of every page's first
 * load. The triggers (ItemHover, PlayerLink) share the handles with them.
 */
const ItemPreviewHost = dynamic(
	() =>
		optionalPart(
			import("./items/preview/item-preview-host").then((m) => m.ItemPreviewHost)
		),
	{ ssr: false }
);
const ProfileHoverCard = dynamic(
	() =>
		optionalPart(
			import("@/components/social/profile-hover").then(
				(m) => m.ProfileHoverCard
			)
		),
	{ ssr: false }
);
/** The badge window (#773): its listener is tiny, the window a later chunk. */
const BadgeWindowHost = dynamic(
	() =>
		optionalPart(
			import("@/components/badges/badge-window-host").then(
				(m) => m.BadgeWindowHost
			)
		),
	{ ssr: false }
);
/** Counts post views, profile visits and follows from posts (#790). */
const PostViewTracker = dynamic(
	() =>
		optionalPart(
			import("@/components/social/post-view-tracker").then(
				(m) => m.PostViewTracker
			)
		),
	{ ssr: false }
);
/** The menu a right-click on a player opens; until it loads, the browser's. */
const PlayerMenu = dynamic(
	() => optionalPart(import("./social/player-menu").then((m) => m.PlayerMenu)),
	{ ssr: false }
);
/** Keeps this browser's notifications in step once they are on (#1532). */
const PushSync = dynamic(
	() => optionalPart(import("./core/push-sync").then((m) => m.PushSync)),
	{ ssr: false }
);
/** The progress and results of bulk jobs, on every page (#1721). */
const BulkJobsHost = dynamic(
	() =>
		optionalPart(
			import("./bulk-jobs/bulk-jobs-host").then((m) => m.BulkJobsHost)
		),
	{ ssr: false }
);
/** Holds endless animations still while they are off screen (#1819). */
const RestOffScreen = dynamic(
	() =>
		optionalPart(
			import("@/components/site/rest-off-screen").then((m) => m.RestOffScreen)
		),
	{ ssr: false }
);
/** Holds GIFs and moving emotes at one frame while nothing may move. */
const StillPictures = dynamic(
	() =>
		optionalPart(
			import("@/components/site/still-pictures").then((m) => m.StillPictures)
		),
	{ ssr: false }
);
/**
 * Follows a change of the viewer's zone (#960). `createQueryClient` has set the
 * zone before the first render, so nothing is drawn in a wrong one meanwhile.
 */
const ViewerZoneSync = dynamic(
	() =>
		optionalPart(import("./viewer-zone-sync").then((m) => m.ViewerZoneSync)),
	{ ssr: false }
);
/** "Confirm it's you" before critical staff actions (#484). */
const TwoStepHost = dynamic(
	() =>
		optionalPart(
			import("./security/two-step/two-step-host").then((m) => m.TwoStepHost)
		),
	{ ssr: false }
);

/*
 * The item card of post text and the composers' item picker (#1429), and the
 * item tiles under a feed post (#840): shared code draws them where they are
 * needed, and only then do they load.
 */
setItemSlots({
	Card: lazy(() =>
		import("./items/share/text-item-card").then((m) => ({
			default: m.TextItemCard,
		}))
	),
	Picker: lazy(() =>
		import("./items/share/text-item-picker").then((m) => ({
			default: m.TextItemPicker,
		}))
	),
	Tf2Tile: lazy(() =>
		import("./items/share/post-tf2-tile").then((m) => ({
			default: m.PostTf2Tile,
		}))
	),
	Tile: lazy(() =>
		import("./items/share/post-item-tile").then((m) => ({
			default: m.PostItemTile,
		}))
	),
});

/** Page-level side effects the query client triggers (router refresh). */
export interface QueryClientHooks {
	refreshPage?: () => void;
}

function makeQueryClient(hooks: QueryClientHooks = {}) {
	let client: QueryClient;
	const applyEffects = (effects: ErrorEffects) => {
		if (effects.signedOut) {
			// The session ended: the shell must stop showing the user and
			// balances now, not at the next /viewer refetch.
			const wasSignedIn = Boolean(client.getQueryData(ME_QUERY_KEY));
			client.setQueryData(ME_QUERY_KEY, null);
			if (wasSignedIn) {
				// After the failed action's own message, so that the one with
				// the Sign in button is in front (#2275).
				setTimeout(toastSignedOut);
			}
		}
		for (const queryKey of effects.invalidate) {
			client.invalidateQueries({ queryKey }).catch(() => undefined);
		}
		if (effects.refreshPage) {
			hooks.refreshPage?.();
		}
	};
	client = new QueryClient({
		defaultOptions: {
			// Without a connection an action fails at once and says so. The
			// library's own default holds it back without a word and sends it
			// later, when nobody expects it any more (#6670).
			mutations: { networkMode: "always" },
			queries: {
				refetchOnWindowFocus: false,
				retry: shouldRetryQuery,
				retryDelay: queryRetryDelay,
				staleTime: 15_000,
			},
		},
		// Mutations without their own `onError` still surface failures; every
		// failed mutation updates the cache for what may have happened.
		mutationCache: new MutationCache({
			onError: (error, _variables, _context, mutation) => {
				// A ban landed (#835): the whole page goes to the ban page.
				if (leaveForBanned(error)) {
					return;
				}
				if (isUnauthorized(error)) {
					// The toast below says so: do not reload it away.
					holdPage();
				}
				applyEffects(
					mutationErrorEffects(error, {
						refreshed: mutation.meta?.refreshed === true,
					})
				);
				// The in-game sign-in may not do this (#1561): always the one toast
				// with "Continue with Steam", also where the caller shows its own
				// message (a toast with this line shares its id).
				if (needsFullSignIn(error) && !mutation.meta?.silent) {
					toast.error(FULL_SIGN_IN_LINE);
					return;
				}
				// An `AbortError` was stopped on purpose (#1141): nothing failed.
				if (
					mutation.options.onError ||
					mutation.meta?.silent ||
					isUnauthorized(error) ||
					error.name === "AbortError"
				) {
					return;
				}
				toast.error(errorMessage(error));
			},
		}),
		queryCache: new QueryCache({
			onError: (error) => {
				if (leaveForBanned(error)) {
					return;
				}
				if (isUnauthorized(error)) {
					applyEffects({ invalidate: [], refreshPage: false, signedOut: true });
				}
			},
		}),
	});
	keepAnswerAges(client);
	return client;
}

/** What the server already knows when the page renders. */
export interface QueryClientSeed {
	/** The server's `getMe()`: `null` signed out, `undefined` when it failed. */
	me?: Me | null;
	/** The API's switches (`getFeatureSwitches()`), so links render on the server. */
	switches?: FeatureSwitches;
}

/**
 * Query client for this browser tab, seeded with what the server loaded:
 * `useMe()` and `useFeatureSwitches()` see the same answer in the server
 * render and the hydration pass (no link or user popping in afterwards).
 */
export function createQueryClient(
	seed: QueryClientSeed = {},
	hooks?: QueryClientHooks
) {
	const client = makeQueryClient(hooks);
	if (seed.me !== undefined) {
		client.setQueryData(ME_QUERY_KEY, seed.me);
		// Times in the first client render use the account's zone (#960); on
		// the server this does nothing.
		setViewerZone(pickedZone(seed.me));
	}
	if (seed.switches !== undefined) {
		client.setQueryData(FEATURE_SWITCHES_QUERY_KEY, seed.switches);
	}
	return client;
}

export default function Providers({
	children,
	initialMe,
	initialSwitches,
	nonce,
}: {
	children: ReactNode;
	initialMe?: Me | null;
	initialSwitches?: FeatureSwitches;
	nonce?: string;
}) {
	const router = useRouter();
	const routerRef = useRef(router);
	routerRef.current = router;
	const [queryClient] = useState(() =>
		createQueryClient(
			{ me: initialMe, switches: initialSwitches },
			{ refreshPage: () => routerRef.current.refresh() }
		)
	);
	return (
		<ThemeProvider nonce={nonce}>
			<CSPProvider nonce={nonce}>
				{/* Skullet's settings are in the site and admin shells (SkulletShell). */}
				<QueryClientProvider client={queryClient}>
					<FlairViewerStyle />
					<ViewerZoneSync />
					<LiveProvider>
						<TooltipProvider delay={300}>
							{/* A banned account sees only the ban page (#835). */}
							<BanGate>
								<AgeGate>{children}</AgeGate>
							</BanGate>
						</TooltipProvider>
					</LiveProvider>
					<ItemPreviewHost />
					<ProfileHoverCard />
					<BadgeWindowHost />
					<PostViewTracker />
					<PlayerMenu />
					<TwoStepHost />
					<PushSync />
					<BulkJobsHost />
					<RestOffScreen />
					<StillPictures />
					<Toaster />
				</QueryClientProvider>
			</CSPProvider>
		</ThemeProvider>
	);
}
