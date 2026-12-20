import { Show } from "solid-js";
import IconOffline from "~icons/ph/wifi-slash-bold";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu from "~/components/menu";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import type { PlayerSelection } from "~/stores/round";

export function OfflinePhones(props: { offline: PlayerSelection[]; onClose: (start: boolean) => void }) {
  const back = () => props.onClose(false);
  return (
    <Layout
      intent="popup"
      header={<TitleBar title={t("select.title")} onBack={back} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      <Menu
        layer={1}
        onBack={back}
        gradient="gradient-sing"
        items={[
          {
            type: "custom",
            interactive: false,
            render: () => (
              <Show when={props.offline.length}>
                <div class="flex flex-col items-center gap-3 pb-6 text-center">
                  <IconOffline class="text-4xl text-yellow-300" />
                  <span class="max-w-full truncate text-3xl font-black">
                    {t("select.phoneOffline")}: {props.offline.map((p) => p.player.username).join(", ")}
                  </span>
                  <p class="text-xl text-white/80">{t("select.phonesOffline")}</p>
                </div>
              </Show>
            ),
          },
          { type: "button", label: t("select.choosePlayers"), action: back },
          {
            type: "button",
            label: props.offline.length ? t("select.startAnyway") : t("select.start"),
            action: () => props.onClose(true),
          },
        ]}
      />
    </Layout>
  );
}
