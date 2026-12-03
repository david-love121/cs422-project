import type { ButtonHTMLAttributes } from "react";
import { ChevronLeft } from "lucide-react";

export default function BackButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="v-back" {...props}>
      <ChevronLeft size={20} strokeWidth={2.5} aria-hidden="true" />
      {children}
    </button>
  );
}
