"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";

import type { LockStep } from "@/components/contract-lock/lock-model";
import { LockLine } from "@/components/contract-lock/lock-panel";

import type { Hub, HubSet } from "../types";
import { campaignLock, type FindCampaign, finderOf } from "./campaign-lock";

const FindContext = createContext<FindCampaign>(() => undefined);

/** Lets a locked campaign show how far the ones before it are. */
export function CampaignLocks({
	children,
	hub,
}: {
	children: ReactNode;
	hub: Hub;
}) {
	const find = useMemo(() => finderOf(hub), [hub]);
	return <FindContext value={find}>{children}</FindContext>;
}

/** Everything a campaign waits for; empty when it is open. */
export const useCampaignLock = (set: HubSet, nowMs: number): LockStep[] =>
	campaignLock(set, nowMs, useContext(FindContext));

/** What a locked campaign waits for, in one line of a row, a card or a bar. */
export function CampaignLockLine({
	className,
	nowMs,
	set,
}: {
	className?: string;
	nowMs: number;
	set: HubSet;
}) {
	return <LockLine className={className} steps={useCampaignLock(set, nowMs)} />;
}
