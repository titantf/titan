"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { type HandlerFacts, handlerFactKey } from "./handler-facts";

/** Leaves the Handler what this page shows; it draws nothing itself. */
export function HandlerFact<T extends keyof HandlerFacts>({
	fact,
	topic,
}: {
	fact: HandlerFacts[T];
	topic: T;
}) {
	const queryClient = useQueryClient();
	useEffect(() => {
		queryClient.setQueryData(handlerFactKey(topic), fact);
	}, [queryClient, topic, fact]);
	return null;
}
