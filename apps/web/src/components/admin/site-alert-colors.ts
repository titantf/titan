import type { SiteAlertColor } from "@hype/contracts/admin";

/**
 * Legacy site-alert colours mapped onto theme tokens, so every variant keeps
 * its contrast in light and dark mode: state colours are dark in light mode
 * (white text) and light in dark mode (black text) → `text-background`.
 * "info" is a soft tint of the brand colour, so the card does not read as one
 * more grey block of the right column; "light" is the grey one and "dark" the
 * inverted one in either theme. "gradient" is `.site-alert-gradient`.
 * `--alert-cta-bg` / `--alert-cta-fg` colour the card's button (a link on its
 * own line, `.site-alert-message` in site-alert.css): the card's ink as the fill
 * and the card's fill as the ink.
 */
/**
 * The ink of each fill on its own, for something laid over a card instead of
 * inside it (the announcement carousel's player). Each is the text class of
 * the same colour below; site-alert-colors.test.ts keeps the two in step.
 */
export const SITE_ALERT_INK_CLASSES: Record<SiteAlertColor, string> = {
	danger: "text-background",
	dark: "text-background",
	gradient: "text-neutral-950",
	info: "text-foreground",
	light: "text-foreground",
	primary: "text-primary-foreground",
	success: "text-background",
	warning: "text-background",
};

export const SITE_ALERT_COLOR_CLASSES: Record<SiteAlertColor, string> = {
	danger:
		"bg-destructive text-background [--alert-cta-bg:var(--background)] [--alert-cta-fg:var(--foreground)]",
	dark: "bg-foreground text-background [--alert-cta-bg:var(--background)] [--alert-cta-fg:var(--foreground)]",
	gradient:
		"site-alert-gradient text-neutral-950 [--alert-cta-bg:#0a0a0a] [--alert-cta-fg:#fff]",
	info: "bg-[color-mix(in_oklab,var(--brand)_16%,var(--muted))] text-foreground [--alert-cta-bg:var(--foreground)] [--alert-cta-fg:var(--background)]",
	light:
		"bg-muted text-foreground [--alert-cta-bg:var(--foreground)] [--alert-cta-fg:var(--background)]",
	primary:
		"bg-primary text-primary-foreground [--alert-cta-bg:var(--primary-foreground)] [--alert-cta-fg:var(--primary)]",
	success:
		"bg-success text-background [--alert-cta-bg:var(--background)] [--alert-cta-fg:var(--foreground)]",
	warning:
		"bg-warning text-background [--alert-cta-bg:var(--background)] [--alert-cta-fg:var(--foreground)]",
};
