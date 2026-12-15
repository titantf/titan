// Shortcuts of the right-click menus (lib/context-menu.ts): how they are
// written on Windows and macOS, and whether a key press is one.

export interface MenuKeys {
	alt?: boolean;
	/** Ctrl on Windows and Linux, ⌘ on macOS. */
	ctrl?: boolean;
	/** `KeyboardEvent.key`; "Delete" is the ⌫ key on macOS. */
	key: string;
}

const SYMBOLS: Record<string, string> = {
	ArrowDown: "↓",
	ArrowLeft: "←",
	ArrowRight: "→",
	ArrowUp: "↑",
	Delete: "Del",
};

/** "Ctrl C" and "Alt ↑" on Windows and Linux, "⌘C" and "⌥↑" on macOS. */
export function keysLabel({ alt, ctrl, key }: MenuKeys, mac: boolean) {
	if (mac) {
		const symbol = key === "Delete" ? "⌫" : (SYMBOLS[key] ?? key);
		return `${alt ? "⌥" : ""}${ctrl ? "⌘" : ""}${symbol}`;
	}
	return [ctrl && "Ctrl", alt && "Alt", SYMBOLS[key] ?? key]
		.filter(Boolean)
		.join(" ");
}

/** The same shortcut for `aria-keyshortcuts`: "Control+C". */
export function ariaKeys({ alt, ctrl, key }: MenuKeys, mac: boolean) {
	return [
		ctrl && (mac ? "Meta" : "Control"),
		alt && "Alt",
		mac && key === "Delete" ? "Backspace" : key,
	]
		.filter(Boolean)
		.join("+");
}

type Press = Pick<
	KeyboardEvent,
	"altKey" | "ctrlKey" | "key" | "metaKey" | "shiftKey"
>;

export function matchesKeys(keys: MenuKeys, press: Press, mac: boolean) {
	const key = mac && keys.key === "Delete" ? "Backspace" : keys.key;
	const command = mac ? press.metaKey : press.ctrlKey;
	const other = mac ? press.ctrlKey : press.metaKey;
	return (
		press.key.toLowerCase() === key.toLowerCase() &&
		command === Boolean(keys.ctrl) &&
		press.altKey === Boolean(keys.alt) &&
		!press.shiftKey &&
		!other
	);
}

interface KeyedRow {
	disabled?: boolean;
	/** Every row and gap has one, which lets a gap be a row with no keys. */
	id?: string;
	keys?: MenuKeys;
	run?: () => void;
}

/** Runs the row whose shortcut was pressed; false when there is none (or it is greyed out). */
export function runKeys(
	rows: readonly KeyedRow[],
	press: Press,
	mac: boolean
): boolean {
	const row = rows.find(
		(r) => r.keys && !r.disabled && matchesKeys(r.keys, press, mac)
	);
	row?.run?.();
	return row !== undefined;
}
