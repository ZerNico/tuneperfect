import type { ErrorComponentProps } from "@tanstack/solid-router";
import { useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, onSettled } from "solid-js";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu, { type MenuItem } from "~/components/menu";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { native } from "~/lib/native/client";
import { report, toCaught } from "~/lib/report";
import { notify } from "~/lib/toast";

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === "string" && message) {
      return message;
    }
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function buildFullDetails(error: unknown, message: string, componentStack?: string): string {
  const parts: string[] = [message];
  if (error instanceof Error && error.stack) {
    parts.push("", error.stack);
  }
  if (componentStack) {
    parts.push("", "--- component ---", componentStack);
  }
  return parts.join("\n");
}

/** Root route error UI — replaces TanStack Router default `ErrorComponent`. */
export function RouteError(props: ErrorComponentProps) {
  const navigate = useNavigate();

  const message = createMemo(() => formatErrorMessage(props.error));
  const fullDetails = createMemo(() => buildFullDetails(props.error, message(), props.info?.componentStack));

  const caught = createMemo(() => toCaught("screen.failed", props.error));
  createEffect(
    () => props.error,
    (error) => report("screen.failed", error),
  );

  // What's on screen is exactly what's sent and copied, without the folders in the original message.
  const [preview, setPreview] = createSignal<string>();
  onSettled(() => {
    void native.reports
      .preview(caught())
      .then(setPreview)
      .catch(() => {});
  });

  const [sent, setSent] = createSignal<"sending" | "sent">();
  const sendReport = async () => {
    if (sent()) return;
    setSent("sending");
    try {
      await native.reports.sendByHand(caught());
      setSent("sent");
    } catch {
      setSent(undefined);
      notify({ message: t("common.routeError.sendFailed"), intent: "error" });
    }
  };

  const goHome = () => {
    void navigate({ to: "/home" });
  };

  const tryAgain = () => {
    props.reset();
  };

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(preview() ?? fullDetails());
      notify({ message: t("common.routeError.copied"), intent: "success" });
    } catch {
      notify({ message: t("common.routeError.copyFailed"), intent: "error" });
    }
  };

  const menuItems = createMemo((): MenuItem[] => [
    {
      type: "custom",
      interactive: false,
      render: () => (
        <div class="flex max-w-full flex-col gap-3 pb-2">
          <p class="font-primary text-lg leading-snug text-white/95">{message()}</p>
          <div class="flex flex-col gap-1">
            <span class="font-primary text-xs font-semibold tracking-wide text-white/50 uppercase">
              {t("common.routeError.detailsHeading")}
            </span>
            <textarea
              readonly
              aria-label={t("common.routeError.detailsHeading")}
              spellcheck={false}
              class="styled-scrollbars min-h-[12rem] w-full min-w-0 resize-y rounded-[0.8cqw] bg-black/35 p-3 font-mono text-xs leading-relaxed ring-1 ring-white/10 outline-none ring-inset focus-visible:ring-2 focus-visible:ring-white/30"
              style={{ color: "rgb(244 244 245)" }}
              value={preview() ?? fullDetails()}
            />
          </div>
        </div>
      ),
    },
    {
      type: "button",
      label: t(sent() ? `common.routeError.${sent()!}` : "common.routeError.send"),
      action: () => {
        void sendReport();
      },
    },
    {
      type: "button",
      label: t("common.routeError.copyDetails"),
      action: () => {
        void copyDetails();
      },
    },
    {
      type: "button",
      label: t("common.routeError.tryAgain"),
      action: tryAgain,
    },
    {
      type: "button",
      label: t("common.routeError.goHome"),
      action: goHome,
    },
  ]);

  return (
    <div class="min-h-screen font-primary text-base text-white">
      <Layout
        intent="secondary"
        header={<TitleBar title={t("common.routeError.title")} onBack={goHome} />}
        footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
      >
        <Menu items={menuItems()} onBack={goHome} gradient="gradient-settings" />
      </Layout>
    </div>
  );
}
