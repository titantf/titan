const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(bytes: number): string {
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < UNITS.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`;
}

export function formatNumber(n: number): string {
	return new Intl.NumberFormat("en-US").format(n);
}

/** Credits are stored in integer cents. */
export function formatCredits(cents: number): string {
	return new Intl.NumberFormat("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	}).format(cents / 100);
}

export function timeAgo(input: number | string): string {
	const ms =
		typeof input === "number" ? input * 1000 : new Date(input).getTime();
	const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
	if (seconds < 60) {
		return "just now";
	}
	const steps: [number, string][] = [
		[60, "m"],
		[3600, "h"],
		[86_400, "d"],
		[2_592_000, "mo"],
		[31_536_000, "y"],
	];
	let label = "m";
	let size = 60;
	for (const [s, l] of steps) {
		if (seconds >= s) {
			size = s;
			label = l;
		}
	}
	return `${Math.floor(seconds / size)}${label} ago`;
}
