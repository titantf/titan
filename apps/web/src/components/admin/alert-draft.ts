// What the alert form sends, and what it does when the alert was saved by
// somebody else in the meantime.
import type { AlertInput, SiteAlert } from "@hype/contracts/admin";
import { ApiError } from "@/lib/api-client";

/** The form as a request, with the version it was opened with (#4264). */
export const alertPayload = (form: SiteAlert): AlertInput => ({
	background: form.background.trim(),
	color: form.color,
	icon: form.icon.trim(),
	message: form.message,
	title: form.title,
	version: form.version,
	videoLink: form.videoLink.trim(),
	videoType: form.videoType,
});

/** The alert as it is saved now, when a save was refused because it changed. */
export function newerAlert(error: unknown): SiteAlert | null {
	if (!(error instanceof ApiError && error.code === "ALERT_CHANGED")) {
		return null;
	}
	const details = error.details as { alert?: SiteAlert } | undefined;
	return details?.alert ?? null;
}
