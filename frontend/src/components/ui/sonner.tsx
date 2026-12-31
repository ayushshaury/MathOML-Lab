"use client"

import { Toaster as Sonner, ToasterProps } from "sonner"
import { useTheme } from "@/lib/theme"

const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useTheme()
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      toastOptions={{
        classNames: {
          success: "[&_[data-icon]]:text-emerald-600",
          error: "[&_[data-icon]]:text-rose-600",
          info: "[&_[data-icon]]:text-brand",
        },
      }}
      style={
        {
          fontFamily: "inherit",
          "--border-radius": "12px",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
