import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["body", "label", "display", "metric"] } },
});

export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
