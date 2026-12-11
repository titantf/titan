import type { Route } from "next";

/** The history page of a serial. The one place that builds this URL. */
export const itemHref = (serial: number) => `/item/${serial}` as Route;
