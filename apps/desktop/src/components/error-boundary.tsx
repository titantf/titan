import { Button } from "@hype/ui/components/button";
import type { ErrorInfo, ReactNode } from "react";
import { Component } from "react";

import { call } from "../lib/tauri";

const MAX_REPORTS = 5;
let reports = 0;
const reported = new WeakSet<object>();

/**
 * Report a UI crash through the Rust API client (the webview never talks to
 * the API itself). Best effort: once per error, a few per app session.
 */
export function reportClientError(error: unknown): void {
	const err = error instanceof Error ? error : new Error(String(error));
	if (reported.has(err) || reports >= MAX_REPORTS) {
		return;
	}
	reported.add(err);
	reports += 1;
	call("report_client_error", {
		report: {
			message: err.message || err.name || "Error",
			name: err.name,
			requestId: (err as { requestId?: string }).requestId ?? null,
			route: window.location.hash.slice(1) || "/",
			stack: err.stack ?? null,
		},
	}).catch(() => undefined);
}

interface State {
	error: Error | null;
}

/** Root boundary: a render crash shows a recovery screen, never a blank window. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
	override state: State = { error: null };

	static getDerivedStateFromError(error: Error): State {
		return { error };
	}

	// biome-ignore lint/style/useThisInClassMethods: React calls this lifecycle method on the instance
	override componentDidCatch(error: Error, _info: ErrorInfo): void {
		reportClientError(error);
	}

	override render() {
		const { error } = this.state;
		if (!error) {
			return this.props.children;
		}
		return (
			<main
				className="flex h-screen flex-col items-center justify-center gap-3 p-6 text-center"
				role="alert"
			>
				<h1 className="text-lg font-semibold">Something went wrong</h1>
				<p className="text-muted-foreground max-w-md text-sm">
					Titan Desktop hit an unexpected error. Your files were not changed.
				</p>
				<div className="flex gap-2">
					<Button onClick={() => this.setState({ error: null })}>
						Try again
					</Button>
					<Button onClick={() => window.location.reload()} variant="outline">
						Reload
					</Button>
				</div>
			</main>
		);
	}
}
