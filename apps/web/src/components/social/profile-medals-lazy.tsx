"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/*
 * The profile's Medals card in a chunk of its own: the medal collection and
 * its art would otherwise be first-load JS of every profile (bundle budget).
 * It draws nothing until its reads are in, so nothing waits on the chunk.
 */
export const ProfileMedalsCard = dynamic(() =>
	optionalPart(import("./profile-medals-card").then((m) => m.ProfileMedalsCard))
);
