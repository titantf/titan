import type { CSSProperties } from "react";
import type { toast as sonnerToast } from "sonner";

import {
	continueWithSteam,
	FULL_SIGN_IN_LABEL,
	FULL_SIGN_IN_LINE,
	FULL_SIGN_IN_TOAST_ID,
} from "@/lib/full-sign-in";
import { keepLoaded } from "@/lib/keep-loaded";

/**
 * The site's toast: Sonner's API, with Sonner loaded on first use. A toast
 * only ever follows something the visitor did or a live event, never the
 * first paint, so no page needs Sonner (about 10 KB gz) in its first-load
 * JS. The <Toaster> is a lazy chunk too (components/providers.tsx) and
 * replays toasts created before it subscribed, so none is lost.
 *
 * Calls return the toast id at once, like Sonner's: one is made up here when
 * the caller passes none, so `toast.dismiss(id)` and updates by id work
 * before Sonner has loaded.
 *
 * Every toast wears the titan capsule with a badge (ui toast.css): a plain
 * `toast()` or `toast.message()` without an icon shows as info, and a
 * custom `duration` reaches the closing timer ring as `--toast-ms`.
 *
 * An amount in the text ("Bought for 3,000 gems") shows as its icon and
 * number, also in the server's own messages (#1114). That drawing loads with
 * Sonner, for the same reason. When its file does not load (no connection, or
 * a page opened before a release) the toast shows with the words alone.
 *
 * An error toast that carries the line of the in-game sign-in's refusal
 * (lib/full-sign-in.ts) becomes the one toast with "Continue with Steam",
 * whoever shows it (#1561).
 */
type Sonner = typeof sonnerToast;
type ToastId = string | number;
type Message = Parameters<Sonner["success"]>[0];
type Options = Parameters<Sonner["success"]>[1];
type Kind = "error" | "info" | "loading" | "message" | "success" | "warning";

type Draw = typeof import("@/components/core/currency-amount").withCurrency;

const loadSonner = keepLoaded(() =>
	import("sonner").then((module) => module.toast)
);
const loadDraw = keepLoaded(() =>
	import("@/components/core/currency-amount").then(
		(module) => module.withCurrency
	)
);
/** The text as it is, for when the icons did not load. */
const inWords: Draw = (text) => text;

function withSonner(use: (sonnerApi: Sonner, draw: Draw) => void): void {
	Promise.all([loadSonner(), loadDraw().catch(() => inWords)])
		.then(([api, draw]) => use(api, draw))
		.catch(() => undefined);
}

/**
 * The closing timer ring (ui toast.css) runs for the toast's own time; a
 * toast that stays until dismissed has none.
 */
function timed<T extends { duration?: number; style?: CSSProperties }>(
	options: T
): T {
	const { duration } = options;
	if (duration === undefined) {
		return options;
	}
	const timer: Record<string, string> = Number.isFinite(duration)
		? { "--toast-ms": `${duration}ms` }
		: { "--toast-ring": "none" };
	return { ...options, style: { ...options.style, ...timer } as CSSProperties };
}

let made = 0;
const idOf = (options: Options): ToastId => {
	if (options?.id !== undefined) {
		return options.id;
	}
	made += 1;
	return `toast-${made}`;
};

function later(kind: Kind | null, message: Message, options?: Options) {
	const id = idOf(options);
	// A toast without a type or icon would have no badge and no timer.
	const as =
		(kind === null || kind === "message") && !options?.icon ? "info" : kind;
	withSonner((sonnerApi, draw) => {
		const call = as ? sonnerApi[as] : sonnerApi;
		const description = draw(options?.description);
		call(
			draw(message),
			timed({ ...options, ...(description ? { description } : null), id })
		);
	});
	return id;
}

const saysFullSignIn = (text: unknown) =>
	typeof text === "string" && text.includes(FULL_SIGN_IN_LINE);

/** The refusal's toast: one at a time, in place of the caller's own. */
function fullSignIn(options?: Options) {
	const { id } = options ?? {};
	if (id !== undefined && id !== FULL_SIGN_IN_TOAST_ID) {
		withSonner((sonnerApi) => sonnerApi.dismiss(id));
	}
	return later("error", FULL_SIGN_IN_LINE, {
		action: {
			label: FULL_SIGN_IN_LABEL,
			onClick: () => continueWithSteam(),
		},
		id: FULL_SIGN_IN_TOAST_ID,
	});
}

const show = (message: Message, options?: Options) =>
	later(null, message, options);

export const toast = Object.assign(show, {
	custom: (
		render: Parameters<Sonner["custom"]>[0],
		options?: Parameters<Sonner["custom"]>[1]
	): ToastId => {
		const id = idOf(options);
		withSonner((sonnerApi) =>
			sonnerApi.custom(render, timed({ ...options, id }))
		);
		return id;
	},
	dismiss: (id?: ToastId): ToastId | undefined => {
		withSonner((sonnerApi) => sonnerApi.dismiss(id));
		return id;
	},
	error: (message: Message, options?: Options) =>
		saysFullSignIn(message) || saysFullSignIn(options?.description)
			? fullSignIn(options)
			: later("error", message, options),
	info: (message: Message, options?: Options) =>
		later("info", message, options),
	loading: (message: Message, options?: Options) =>
		later("loading", message, options),
	message: (message: Message, options?: Options) =>
		later("message", message, options),
	success: (message: Message, options?: Options) =>
		later("success", message, options),
	warning: (message: Message, options?: Options) =>
		later("warning", message, options),
});
