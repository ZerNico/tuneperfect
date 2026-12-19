import { Show, useContext } from "solid-js";
import IconQueue from "~icons/ph/queue-bold";

import PageHeader from "~/components/page-header";
import { QueueControls } from "~/components/song-library";
import { SongQueue } from "~/components/song-queue";
import Button from "~/components/ui/button";
import EmptyState from "~/components/ui/empty-state";
import RowPlaceholders from "~/components/ui/row-placeholders";
import { t } from "~/lib/i18n";
import { QueueContext } from "~/lib/queue";

/** Up next, a view of the Songs page of its own: the queue, and for full control how to start it. */
export default function QueueView(props: { onClose: () => void }) {
  const queue = useContext(QueueContext);
  return (
    <>
      <PageHeader back={{ onClick: props.onClose, label: t("songs.backToSongs") }} title={t("queue.upNext")} />
      <Show when={queue.state()} fallback={<RowPlaceholders list count={6} />}>
        {(state) => (
          <div class="flex flex-col gap-6">
            <QueueControls />
            <Show
              when={state().count || state().current || state().requests.length}
              fallback={
                <EmptyState
                  accent
                  icon={<IconQueue />}
                  title={t("queue.emptyTitle")}
                  description={t("queue.emptyHint")}
                  action={
                    <Button intent="gradient" class="px-6" onClick={props.onClose}>
                      {t("queue.browse")}
                    </Button>
                  }
                />
              }
            >
              <SongQueue state={state()} />
            </Show>
          </div>
        )}
      </Show>
    </>
  );
}
