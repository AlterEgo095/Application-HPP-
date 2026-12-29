import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-10 w-full min-w-0 rounded-lg border border-gray-300 bg-card px-3 py-2 text-sm text-foreground shadow-none transition-[color,box-shadow] outline-none",
        "selection:bg-primary selection:text-primary-foreground placeholder:text-gray-400",
        "file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-navy-500 focus-visible:ring-[3px] focus-visible:ring-[rgba(27,58,107,0.12)]",
        "aria-invalid:border-red-600 aria-invalid:ring-[3px] aria-invalid:ring-red-600/20",
        "dark:border-gray-700 dark:bg-card dark:focus-visible:border-navy-400",
        className
      )}
      {...props}
    />
  )
}

export { Input }
