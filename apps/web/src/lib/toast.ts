import type { toast as sonnerToast } from "sonner";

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
 */
type Sonner = typeof sonnerToast;
type ToastId = string | number;
type Message = Parameters<Sonner["success"]>[0];
type Options = Parameters<Sonner["success"]>[1];
type Kind = "error" | "info" | "loading" | "message" | "success" | "warning";

let sonner: Promise<Sonner> | undefined;

function withSonner(use: (sonnerApi: Sonner) => void): void {
	sonner ??= import("sonner").then((module) => module.toast);
	sonner.then(use).catch(() => undefined);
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
	withSonner((sonnerApi) => {
		const call = kind ? sonnerApi[kind] : sonnerApi;
		call(message, { ...options, id });
	});
	return id;
}

const show = (message: Message, options?: Options) =>
	later(null, message, options);

export const toast = Object.assign(show, {
	custom: (
		render: Parameters<Sonner["custom"]>[0],
		options?: Parameters<Sonner["custom"]>[1]
	): ToastId => {
		const id = idOf(options);
		withSonner((sonnerApi) => sonnerApi.custom(render, { ...options, id }));
		return id;
	},
	dismiss: (id?: ToastId): ToastId | undefined => {
		withSonner((sonnerApi) => sonnerApi.dismiss(id));
		return id;
	},
	error: (message: Message, options?: Options) =>
		later("error", message, options),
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
