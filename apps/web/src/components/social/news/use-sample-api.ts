"use client";

import { useEffect } from "react";

import type { SampleApi } from "./sample-api";

// The preview's stand-in for the network: one wrapper around `fetch`, put in
// place once, that asks the sample of the preview that is open right now.
// With no preview open it passes every call through untouched.
let current: SampleApi | null = null;
let wrapped = false;

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
	if (typeof body !== "string") {
		return {};
	}
	try {
		return JSON.parse(body) as Record<string, unknown>;
	} catch {
		return {};
	}
}

function activate(sample: SampleApi) {
	current = sample;
	if (wrapped) {
		return;
	}
	wrapped = true;
	const real = window.fetch.bind(window);
	const sampled = async (input: RequestInfo | URL, init?: RequestInit) => {
		const raw = input instanceof Request ? input.url : String(input);
		const url = new URL(raw, window.location.origin);
		const answer =
			current && url.origin === window.location.origin
				? current(
						(init?.method ?? "GET").toUpperCase(),
						url,
						parseBody(init?.body)
					)
				: null;
		if (!answer) {
			return real(input, init);
		}
		// A short wait, so pending states can be seen.
		await new Promise((resolve) => {
			setTimeout(resolve, 150);
		});
		return new Response(JSON.stringify(answer.body), {
			headers: { "Content-Type": "application/json" },
			status: answer.status,
		});
	};
	window.fetch = sampled as typeof window.fetch;
}

/**
 * Answers the page's social API calls from `sample` while the calling
 * component is mounted. Dev preview only.
 */
export function useSampleApi(sample: SampleApi) {
	// During render too: the feed's first requests start in child effects,
	// which run before this component's own effect.
	if (typeof window !== "undefined") {
		activate(sample);
	}
	useEffect(() => {
		activate(sample);
		return () => {
			if (current === sample) {
				current = null;
			}
		};
	}, [sample]);
}
