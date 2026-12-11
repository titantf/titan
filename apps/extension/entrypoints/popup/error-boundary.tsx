import { CLIENT_HEADER, clientHeaderValue } from "@hype/contracts/client";
import type { ErrorInfo, ReactNode } from "react";
import { Component } from "react";

import { EXTENSION_VERSION, SITE_URL } from "@/lib/api";
import {
	clientErrorReport,
	createReportGate,
	sendClientError,
} from "@/lib/client-errors";

import { ErrorNotice } from "./components";

const reportGate = createReportGate();

/** Report a crash of the popup (best effort, a few per popup). */
export function reportPopupError(error: unknown): void {
	const err = error instanceof Error ? error : new Error(String(error));
	if (!reportGate(err)) {
		return;
	}
	sendClientError(SITE_URL, clientErrorReport(err, EXTENSION_VERSION), {
		headers: {
			[CLIENT_HEADER]: clientHeaderValue("extension", EXTENSION_VERSION),
		},
	});
}

interface State {
	error: Error | null;
}

/** Root boundary of the popup: a render crash shows a retry, never a blank popup. */
export class PopupErrorBoundary extends Component<
	{ children: ReactNode },
	State
> {
	override state: State = { error: null };

	static getDerivedStateFromError(error: Error): State {
		return { error };
	}

	// biome-ignore lint/style/useThisInClassMethods: React calls this lifecycle method on the instance
	override componentDidCatch(error: Error, _info: ErrorInfo): void {
		reportPopupError(error);
	}

	override render() {
		if (this.state.error) {
			return (
				<main>
					<ErrorNotice
						message="Something went wrong in the extension."
						onRetry={() => this.setState({ error: null })}
					/>
				</main>
			);
		}
		return this.props.children;
	}
}
