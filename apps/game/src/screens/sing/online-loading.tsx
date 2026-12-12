import { useNavigate } from "@tanstack/solid-router";
import { createMemo, createSignal, onSettled } from "solid-js";

import Layout from "~/components/layout";
import LoadingPanel from "~/components/loading-panel";
import { t } from "~/lib/i18n";
import { notify } from "~/lib/toast";
import { usdbStore } from "~/stores/usdb";

export default function OnlineLoadingScreen() {
  const navigate = useNavigate();
  const [status, setStatus] = createSignal(t("online.initializing"));

  // The screen can be left (back) while it waits: what's left of the work then doesn't navigate or report.
  const load = async (signal: AbortSignal) => {
    // 1. Initialize the store (loads catalog + credentials from disk)
    if (!usdbStore.initialized()) {
      setStatus(t("online.loadingCatalog"));
      await usdbStore.initialize();
      if (signal.aborted) return;
    }

    // 2. Establish a session for this process (cookies reset every launch).
    if (!usdbStore.sessionActive()) {
      const { username, password } = usdbStore.credentials();
      if (!username || !password) {
        notify({ message: t("online.loginRequired"), intent: "error" });
        navigate({ to: "/sing" });
        return;
      }

      setStatus(t("online.loggingIn"));
      const success = await usdbStore.login();
      if (signal.aborted) return;
      if (!success) {
        notify({ message: t("settings.sections.usdb.loginFailed"), intent: "error" });
        navigate({ to: "/sing" });
        return;
      }
    }

    // 3. Sync catalog if needed
    if (usdbStore.catalog().length === 0) {
      setStatus(t("online.syncing"));
      const synced = await usdbStore.syncCatalog();
      if (signal.aborted) return;
      // An empty catalogue has nothing to browse.
      if (!synced || usdbStore.catalog().length === 0) {
        notify({ message: t("online.syncFailed"), intent: "error" });
        navigate({ to: "/sing" });
        return;
      }
    } else {
      // Incremental sync in background — don't block navigation
      void usdbStore.syncCatalog();
    }

    if (signal.aborted) return;
    navigate({ to: "/sing/online", replace: true });
  };

  onSettled(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  });

  const progress = createMemo(() => {
    const p = usdbStore.syncProgress();
    if (!usdbStore.syncing() || !p || p.total === 0) return null;
    return (p.fetched / p.total) * 100;
  });

  return (
    <Layout>
      <div class="flex grow items-center justify-center p-4">
        <LoadingPanel
          title={t("online.title")}
          progress={progress()}
          detail={status()}
          fill="gradient-sing bg-linear-to-r"
        />
      </div>
    </Layout>
  );
}
