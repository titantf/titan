// Who wears a flair, for CSS: the `data-flair-owner` attribute and the
// "Show other players' flair" rule. No catalog import: the root layout's
// <FlairViewerStyle> uses it on every page. Tested in flair-model.test.ts.

const STEAMID64_RE = /^\d{17}$/u;

/** A SteamID64 safe to put in a CSS attribute selector, else "". */
export const safeSteamId = (steamId: string | null | undefined): string =>
	steamId && STEAMID64_RE.test(steamId) ? steamId : "";

/**
 * `data-flair-owner` of a wearer: "u" and the SteamID64, so it is a CSS
 * identifier and the rule below needs no quotes (React escapes quotes in
 * text, and the rule is the text of a <style>).
 */
export const ownerAttr = (steamId: string | null | undefined): string =>
	`u${safeSteamId(steamId)}`;

/**
 * The style rule that hides other players' flair while "Show other players'
 * flair" is off (`data-flair-others="off"` on <html>). The viewer's own flair
 * (`data-flair-owner` equal to theirs) stays. Signed out, every owner is
 * "other" (a wearer without a SteamID64 is "u", never matched by a viewer).
 * The SteamID64 is checked to be 17 digits, so nothing but digits reaches the
 * stylesheet.
 *
 * One hat per head: the viewer's own flair hat is still drawn, so their
 * December Santa hat stays hidden; the Santa hat of others comes back with
 * their flair hat gone (flair.css hides it only while others' flair shows).
 */
export function othersOffRule(
	viewerSteamId: string | null | undefined
): string {
	const me = safeSteamId(viewerSteamId);
	const self = me ? `:not([data-flair-owner=u${me}])` : "";
	const other = `html[data-flair-others=off] [data-flair-owner]${self}`;
	const rules = [
		`${other} [data-flair-art]{display:none!important}`,
		`${other} .flair-name{background:none!important;-webkit-text-fill-color:currentColor!important;text-shadow:none!important;font-family:inherit!important;font-weight:inherit!important;letter-spacing:inherit!important}`,
	];
	if (me) {
		rules.push(
			`html[data-flair-others=off] [data-flair-hat][data-flair-owner=u${me}] [data-season-decor]{display:none}`
		);
	}
	return rules.join("\n");
}
