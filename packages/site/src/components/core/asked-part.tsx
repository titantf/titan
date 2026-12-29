"use client";

import { Component, type ReactNode } from "react";

import { canStayWithout } from "@/lib/optional-part";

interface Props {
	children: ReactNode;
	/** The code did not load: draw the page as before the press, and say so. */
	onMissing: () => void;
}

interface State {
	/** An error that is not a missing file, on its way to the error screen. */
	bug: { error: unknown } | null;
	failed: boolean;
}

/**
 * Around a part the player asked for whose code loads on that press. When its
 * file does not load (no connection, or a page opened before a release) the
 * page stays, with everything typed on it, and `onMissing` runs. Without this
 * the page's error screen took the place of the page, and the text of an
 * unsent message was gone. Any other error still goes to that screen. Give it
 * a new `key` to try again.
 */
export class AskedPart extends Component<Props, State> {
	static getDerivedStateFromError(): Partial<State> {
		return { failed: true };
	}

	override state: State = { bug: null, failed: false };

	override componentDidCatch(error: unknown): void {
		if (canStayWithout(error)) {
			this.props.onMissing();
			return;
		}
		this.setState({ bug: { error } });
	}

	override render(): ReactNode {
		const { bug, failed } = this.state;
		if (bug) {
			throw bug.error;
		}
		return failed ? null : this.props.children;
	}
}
