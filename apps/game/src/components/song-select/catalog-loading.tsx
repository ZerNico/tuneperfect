import IconEsc from "~icons/sing/esc-key";
import IconB from "~icons/sing/gamepad-b";

import LoadingPanel from "~/components/loading-panel";
import KeyGlyph from "~/components/ui/key-glyph";
import { useNavigation } from "~/hooks/navigation";
import { formatNumber, t } from "~/lib/i18n";
import { collectionsStore } from "~/stores/collections";
import { songsStore } from "~/stores/songs";
import { usdbStore } from "~/stores/usdb";

export function CatalogLoading(props: { onBack: () => void }) {
  const progress = usdbStore.syncProgress;
  const percent = () => {
    const page = progress();
    // Only the bar uses the estimate. The caption shows the actual count, not a guessed total.
    if (!page?.total || !page.fetched) return null;
    return page.indexing ? 100 : Math.min(98, (100 * page.fetched) / page.total);
  };
  const hasLocal = () => songsStore.songs().length > 0;
  const back = () => {
    if (hasLocal()) collectionsStore.browseLocal();
    else props.onBack();
  };
  useNavigation({ layer: 3, actions: { back } });

  return (
    <dialog
      open
      class="absolute inset-0 z-30 grid size-full place-items-center bg-black/62 text-white backdrop-blur-md"
      aria-modal="true"
      aria-label={t("library.loading")}
    >
      <div class="layout @container relative grid place-items-center">
        <LoadingPanel
          title={t("library.loading")}
          progress={percent()}
          detail={t(progress()?.indexing ? "library.preparingSearch" : "library.songsLoaded")}
          count={formatNumber(progress()?.fetched ?? 0)}
        />
        <button
          type="button"
          class="absolute bottom-16 left-16 flex cursor-pointer items-center gap-3 text-2xl font-bold hover:text-green-200"
          onClick={back}
        >
          <KeyGlyph keyboard={IconEsc} gamepad={IconB} class="text-3xl" />
          {hasLocal() ? t("library.browseLocal") : t("common.keyHints.back")}
        </button>
      </div>
    </dialog>
  );
}
