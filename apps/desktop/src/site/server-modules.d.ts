// The server parts of packages/site the launcher imports: see
// site-modules.d.ts, which this list is a part of.

declare module "@hype/site/components/core/flag" {
	import type { ComponentType } from "react";

	export const Flag: ComponentType<{
		className?: string;
		code: string | null | undefined;
		label?: string;
	}>;
}

declare module "@hype/site/components/servers/server-place" {
	export interface Place {
		countryId: string;
		flagId?: string | null;
	}

	export function serverFlag(server: Place): string;
	export function serverPlace(server: Place): string;
}
