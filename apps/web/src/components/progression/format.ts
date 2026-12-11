const dateFmt = new Intl.DateTimeFormat("en-US", {
	day: "2-digit",
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

/** "January 05, 2026" (legacy `date("F d, Y")`). */
export const formatLongDate = (iso: string): string =>
	dateFmt.format(new Date(iso));

const dateTimeFmt = new Intl.DateTimeFormat("en-US", {
	dateStyle: "medium",
	timeStyle: "short",
});

export const formatDateTime = (iso: string): string =>
	dateTimeFmt.format(new Date(iso));
