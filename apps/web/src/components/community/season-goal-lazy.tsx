"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/** The season goal as a chunk of its own: most seasons' first days have none. */
export const SeasonGoalLazy = dynamic(() =>
	optionalPart(import("./season-goal").then((m) => m.SeasonGoal))
);
