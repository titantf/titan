"use client";

// Base UI injects small inline scripts (Slider thumb / Tabs indicator
// pre-hydration positioning); they need the per-request CSP nonce.
export { CSPProvider } from "@base-ui/react/csp-provider";
