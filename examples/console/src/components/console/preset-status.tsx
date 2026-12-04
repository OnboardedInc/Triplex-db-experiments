import { Button } from "@/components/ui/button";
import { presetStatus } from "@/lib/playground-preset";

export function PresetStatus({
  checks,
}: {
  checks: readonly (Parameters<typeof presetStatus>[0] & { refetch: () => unknown })[];
}) {
  const states = checks.map(presetStatus);
  const unverified = checks.filter((_, i) => states[i] === "unverified");
  return (
    <div className="text-muted-foreground text-xs" aria-live="polite">
      {states.includes("checking") && <p>Checking examples for this selection…</p>}
      {unverified.length > 0 && (
        <p>
          Some examples could not be checked.{" "}
          <Button
            variant="link"
            size="sm"
            onClick={() => unverified.forEach((check) => check.refetch())}
          >
            Retry
          </Button>
        </p>
      )}
      {states.length > 0 && states.every((state) => state === "empty") && (
        <p>No examples returned results for this selection.</p>
      )}
    </div>
  );
}
