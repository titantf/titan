"use client";

import type { StartupMeta } from "@hype/contracts/support";
import Link from "next/link";
import { useEffect, useState } from "react";

import { DocsTable } from "./docs-table";
import "@/docs.css";

/** Give up on the price request after five seconds. */
const TIMEOUT_MS = 5000;

const money = new Intl.NumberFormat("en-US", {
	currency: "USD",
	style: "currency",
});

type Plan = StartupMeta["plans"][number];
type Prices = StartupMeta | "loading" | "failed";

const isPlan = (p: Partial<Plan> | null): p is Plan =>
	typeof p?.cents === "number" &&
	typeof p.months === "number" &&
	typeof p.id === "string";

const isMeta = (meta: Partial<StartupMeta> | null): meta is StartupMeta =>
	typeof meta?.hosting?.name === "string" &&
	typeof meta.hosting.memoryMb === "number" &&
	Array.isArray(meta.plans) &&
	meta.plans.every(isPlan);

/**
 * Loaded in the browser: docs pages are built ahead of time, so the price
 * comes from the API (same origin) when the reader opens the page.
 */
async function loadPrices(): Promise<StartupMeta | null> {
	try {
		const res = await fetch("/api/support/startups/meta", {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!res.ok) {
			return null;
		}
		const meta = (await res.json()) as Partial<StartupMeta> | null;
		return isMeta(meta) ? meta : null;
	} catch {
		return null;
	}
}

const priceOf = (p: Plan) =>
	p.keys ? (
		<>
			<strong>{money.format(p.cents / 100)}</strong> or{" "}
			<strong>{p.keys} keys</strong>
		</>
	) : (
		<strong>{money.format(p.cents / 100)}</strong>
	);

/**
 * `<SponsoredPrices />` in the docs: the sponsored server price table, live
 * from GET /api/support/startups/meta (titantf/titan#672). The docs app has
 * its own copy (apps/fumadocs/src/components/sponsored-prices.tsx).
 */
export function SponsoredPrices() {
	const [prices, setPrices] = useState<Prices>("loading");

	useEffect(() => {
		let live = true;
		loadPrices().then((meta) => {
			if (live) {
				setPrices(meta ?? "failed");
			}
		});
		return () => {
			live = false;
		};
	}, []);

	if (prices === "loading") {
		return <p aria-busy="true">Loading today&apos;s prices…</p>;
	}
	if (prices === "failed") {
		return (
			<p>
				Prices could not be loaded right now. The{" "}
				<Link href="/servers/sponsored/order">order page</Link> always shows
				today&apos;s price.
			</p>
		);
	}
	const gb = Math.round(prices.hosting.memoryMb / 1024);
	return (
		<>
			<DocsTable>
				<thead>
					<tr>
						<th>Plan</th>
						<th>Price</th>
						<th>Covers</th>
					</tr>
				</thead>
				<tbody>
					{prices.plans.map((p) => (
						<tr key={p.id}>
							<td>{p.id}</td>
							<td>{priceOf(p)}</td>
							<td>
								{p.months} {p.months === 1 ? "month" : "months"}
							</td>
						</tr>
					))}
				</tbody>
			</DocsTable>
			<p>
				Your server runs on the <strong>{prices.hosting.name}</strong> hosting
				plan ({gb} GB of memory). These are today&apos;s prices.
			</p>
		</>
	);
}
