// Reads what is under a right-click (lib/context-menu.ts MenuTarget) and runs
// the text, link and image rows against it. The clipboard goes through the
// async Clipboard API: WebView2, WebKitGTK and WKWebView all have it in a
// secure context (the app is served from tauri://localhost or
// http://tauri.localhost, both secure).
import { toast } from "sonner";

import type { MenuTarget, TextActions } from "./context-menu";
import { keysLabel } from "./menu-keys";
import { call, errorMessage } from "./tauri";

/** macOS shows ⌘ shortcuts; Windows and Linux Ctrl. */
export const IS_MAC =
	typeof navigator !== "undefined" && /Mac/u.test(navigator.userAgent);

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Input types that hold editable text (not checkboxes, ranges or buttons). */
const TEXT_INPUTS = new Set([
	"",
	"email",
	"number",
	"password",
	"search",
	"tel",
	"text",
	"url",
]);

function fieldOf(el: Element | null): Field | HTMLElement | null {
	const host = el?.closest("input, textarea, [contenteditable='true']");
	if (!host) {
		return null;
	}
	if (host instanceof HTMLInputElement) {
		return TEXT_INPUTS.has(host.type) ? host : null;
	}
	return host as HTMLElement;
}

function fieldSelection(field: Field | HTMLElement): string {
	if (
		field instanceof HTMLInputElement ||
		field instanceof HTMLTextAreaElement
	) {
		const start = field.selectionStart ?? 0;
		const end = field.selectionEnd ?? 0;
		// Passwords are never copied out, like a browser's own menu.
		if (field.type === "password") {
			return "";
		}
		return field.value.slice(start, end);
	}
	return window.getSelection()?.toString() ?? "";
}

/** A link's address when it is http(s); anything else gets no link rows. */
export function webLink(el: Element | null): string | null {
	const anchor = el?.closest("a[href]");
	if (!(anchor instanceof HTMLAnchorElement)) {
		return null;
	}
	try {
		const url = new URL(anchor.href);
		return url.protocol === "https:" || url.protocol === "http:"
			? url.href
			: null;
	} catch {
		return null;
	}
}

/** A snapshot of the target, taken when the menu opens (focus moves to the menu after). */
export interface TargetSnapshot {
	element: Element | null;
	field: Field | HTMLElement | null;
	/** The field's selection range, restored before Cut and Paste. */
	range: [number, number] | null;
	target: MenuTarget;
	/** Selected text: inside the field, else on the page. */
	text: string;
}

export function readTarget(element: Element | null): TargetSnapshot {
	const field = fieldOf(element);
	const image = element?.closest("img");
	let range: [number, number] | null = null;
	let text = "";
	if (field) {
		text = fieldSelection(field);
		if (
			field instanceof HTMLInputElement ||
			field instanceof HTMLTextAreaElement
		) {
			range = [field.selectionStart ?? 0, field.selectionEnd ?? 0];
		}
	} else {
		text = window.getSelection()?.toString() ?? "";
	}
	const value =
		field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
			? field.value
			: (field?.textContent ?? "");
	return {
		element,
		field,
		range,
		target: {
			editable: field
				? {
						hasSelection: text.length > 0,
						hasText: value.length > 0,
						readOnly:
							(field instanceof HTMLInputElement ||
								field instanceof HTMLTextAreaElement) &&
							(field.readOnly || field.disabled),
					}
				: null,
			image:
				image instanceof HTMLImageElement
					? image.currentSrc || image.src
					: null,
			link: webLink(element),
			selection: field ? "" : text,
		},
		text,
	};
}

export async function copyText(text: string, done?: string) {
	try {
		await navigator.clipboard.writeText(text);
		if (done) {
			toast.success(done);
		}
	} catch (error) {
		toast.error(`Couldn't copy: ${errorMessage(error)}`);
	}
}

/** Puts focus and the saved selection back in the field. */
function refocus(snapshot: TargetSnapshot) {
	const { field, range } = snapshot;
	if (!field) {
		return;
	}
	field.focus();
	if (
		range &&
		(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
	) {
		field.setSelectionRange(range[0], range[1]);
	}
}

/**
 * Types `text` into the focused field the way the keyboard would, so React's
 * onChange fires and Ctrl+Z undoes it. `execCommand("insertText")` is
 * deprecated but still the only call every engine supports for that.
 */
function insertText(text: string) {
	document.execCommand("insertText", false, text);
}

/** Draws an image into a PNG for the clipboard (it must load with CORS, or the canvas is tainted). */
async function pngOf(src: string): Promise<Blob> {
	const image = new Image();
	image.crossOrigin = "anonymous";
	image.src = src;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	canvas.getContext("2d")?.drawImage(image, 0, 0);
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(blob) =>
				blob ? resolve(blob) : reject(new Error("the image can't be read")),
			"image/png"
		)
	);
}

export function textActions(snapshot: TargetSnapshot): TextActions {
	const { target } = snapshot;
	return {
		copy: () => {
			copyText(snapshot.text);
		},
		copyImage: async () => {
			if (!target.image) {
				return;
			}
			try {
				const blob = await pngOf(target.image);
				await navigator.clipboard.write([
					new ClipboardItem({ "image/png": blob }),
				]);
				toast.success("Image copied");
			} catch {
				toast.error("Couldn't copy this image");
			}
		},
		copyLink: () => {
			if (target.link) {
				copyText(target.link, "Link copied");
			}
		},
		cut: async () => {
			await copyText(snapshot.text);
			refocus(snapshot);
			insertText("");
		},
		openLink: () => {
			if (target.link) {
				call("open_link", { url: target.link }).catch((error: unknown) =>
					toast.error(errorMessage(error))
				);
			}
		},
		paste: async () => {
			let text = "";
			try {
				text = await navigator.clipboard.readText();
			} catch {
				refocus(snapshot);
				toast.error(
					`Couldn't read the clipboard. Press ${keysLabel({ ctrl: true, key: "V" }, IS_MAC)} to paste.`
				);
				return;
			}
			refocus(snapshot);
			insertText(text);
		},
		selectAll: () => {
			const { field, element } = snapshot;
			if (
				field instanceof HTMLInputElement ||
				field instanceof HTMLTextAreaElement
			) {
				field.focus();
				field.select();
				return;
			}
			const block =
				field ??
				element?.closest(".selectable") ??
				window
					.getSelection()
					?.anchorNode?.parentElement?.closest(".selectable");
			if (block) {
				window.getSelection()?.selectAllChildren(block);
			}
		},
	};
}
