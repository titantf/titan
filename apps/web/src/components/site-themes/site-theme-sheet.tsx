"use client";

// The styles of the site themes (#1784) and of an own design (#1947). Only who
// wears or tries one loads them (#2933): the server through WornSiteTheme, the
// browser through loadSiteThemes, a preview by importing this file.
import "@hype/ui/site-themes.css";
import "@/site-own.css";

/** Nothing to see: its styles come with it. */
export const SiteThemeSheet = () => null;
