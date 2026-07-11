"use client";

import { ThemeProvider as NextThemeProvider } from "next-themes";
import type { ComponentProps } from "react";

/**
 * Thin client wrapper so the (server) root layout can mount next-themes.
 * Flips a `.dark` class on <html>; our CSS variables (globals.css) do the rest.
 */
export function ThemeProvider(props: ComponentProps<typeof NextThemeProvider>) {
  return <NextThemeProvider {...props} />;
}
