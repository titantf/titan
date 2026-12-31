import type { ReactNode } from "react";

import { StatusScreen } from "@/components/core/status-screen";

/**
 * The "site is not serving right now" screen: `/maintenance` (the manual
 * switch) and the API-down state of the error boundaries
 * (api-down-screen.tsx). No status code and no ref: neither is a bug.
 */
export function MaintenanceScreen({
	children,
	description,
	errorBoundary,
	title,
}: {
	/** A quiet line under the copy (the API-down re-check). */
	children?: ReactNode;
	description: ReactNode;
	/** Set when an error boundary renders it (`data-error-boundary`). */
	errorBoundary?: string;
	title: ReactNode;
}) {
	return (
		<StatusScreen
			art="engineer"
			description={description}
			errorBoundary={errorBoundary}
			title={title}
		>
			{children}
		</StatusScreen>
	);
}
