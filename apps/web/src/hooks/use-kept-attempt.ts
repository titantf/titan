"use client";

import { useMemo } from "react";

import { createKeptAttempt } from "@/lib/kept-attempt";

/** One attempt at a time for a form (`createKeptAttempt`), kept in this tab. */
export const useKeptAttempt = (storageKey: string | null) =>
	useMemo(() => createKeptAttempt(storageKey), [storageKey]);
