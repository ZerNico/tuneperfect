import { useNavigate } from "@tanstack/solid-router";
import { createMemo } from "solid-js";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu, { type MenuItem } from "~/components/menu";
import { t } from "~/lib/i18n";
import { settingsStore } from "~/stores/settings";

/** Asked once. Until there is an answer, errors wait in the main process. */
export default function ShareReportsScreen() {
  const navigate = useNavigate();

  const answer = (share: boolean) => {
    settingsStore.setGeneral("shareReports", share);
    void navigate({ to: "/create-lobby" });
  };

  const menuItems = createMemo((): MenuItem[] => [
    { type: "button", label: t("shareReports.yes"), action: () => answer(true) },
    { type: "button", label: t("shareReports.no"), action: () => answer(false) },
  ]);

  return (
    <Layout intent="primary" footer={<KeyHints hints={["navigate", "confirm"]} />}>
      <div class="flex w-full grow flex-col justify-center">
        <h1 class="mb-[3cqh] text-center text-5xl font-bold">{t("shareReports.title")}</h1>
        <div class="mx-auto mb-[6cqh] flex max-w-[64cqw] flex-col gap-[1cqh] text-center text-xl text-white/80">
          <p>{t("shareReports.what")}</p>
          <p>{t("shareReports.change")}</p>
          <p class="mt-[1cqh] text-base text-white/50">tuneperfect.org/privacy-policy</p>
        </div>
        <Menu items={menuItems()} gradient="gradient-settings" class="h-min grow-0" />
      </div>
    </Layout>
  );
}
