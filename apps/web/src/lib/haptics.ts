/**
 * A short buzz where the phone has one (Android Chrome); a no-op elsewhere
 * (iOS Safari has no vibration API) and for reduced motion.
 */
export function haptic(ms = 10): void {
	if (
		typeof navigator === "undefined" ||
		!("vibrate" in navigator) ||
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return;
	}
	try {
		navigator.vibrate(ms);
	} catch {
		// Blocked before the first tap on the page: nothing to do.
	}
}
