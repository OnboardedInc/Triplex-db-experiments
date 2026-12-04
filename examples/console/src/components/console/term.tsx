import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { terms } from "@/lib/terms";

// [DX-CON4] Why: the same focusable label explains the term and opens its guide.
// Rejected: a link inside the hover card (the link would be unreachable by tabbing).
export function Term({ term, children }: { term: keyof typeof terms; children?: ReactNode }) {
  const [description, page] = terms[term];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          className="rounded-sm underline decoration-dotted underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
          href={`https://triplex.build/${page}`}
          target="_blank"
          rel="noreferrer"
          data-help-term={term}
        >
          {children ?? term}
        </a>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{description} Open the guide for more.</TooltipContent>
    </Tooltip>
  );
}
