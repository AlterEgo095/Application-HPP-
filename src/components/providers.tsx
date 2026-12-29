'use client'

import { ThemeProvider } from 'next-themes'

/**
 * Providers globaux — Phase 8J dark mode.
 * attribute="class" : piloté par la variable CSS `.dark` de globals.css.
 * defaultTheme="system" + localStorage (clé "theme") : préférence utilisateur persistée.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="theme"
    >
      {children}
    </ThemeProvider>
  )
}
