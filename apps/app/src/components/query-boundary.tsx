import type { JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import { Errored, Loading } from "solid-js";

import Button from "~/components/ui/button";
import { t } from "~/lib/i18n";

/**
 * A section that loads on its own: its placeholder while the data it reads is still on the way, and an error with
 * a retry when a first load failed, so the rest of the page stays usable either way. (A failed refresh keeps the
 * data it has: Solid Query only throws when there's nothing to show.)
 */
export default function QueryBoundary(props: {
  fallback: JSX.Element;
  error: string;
  /** Shown above the error (the placeholder brings its own), e.g. a page header with a way back. */
  errorHeader?: JSX.Element;
  children: JSX.Element;
}) {
  const queryClient = useQueryClient();

  return (
    <Errored
      fallback={(_error, reset) => (
        <>
          {props.errorHeader}
          <LoadError
            message={props.error}
            onRetry={async () => {
              // The failed queries keep their error until they're asked again: start them over, then render again.
              await queryClient.resetQueries({ predicate: (query) => query.state.status === "error" });
              reset();
            }}
          />
        </>
      )}
    >
      <Loading fallback={props.fallback}>{props.children}</Loading>
    </Errored>
  );
}

export function LoadError(props: { message: string; onRetry: () => unknown }) {
  return (
    <div class="flex flex-col items-center gap-3 rounded-[12px] bg-white/7 px-4 py-6 text-center">
      <p class="text-white/70">{props.message}</p>
      <Button onClick={() => props.onRetry()}>{t("error.retry")}</Button>
    </div>
  );
}
