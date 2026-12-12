import { Match, Switch } from "solid-js";
import { Dynamic } from "solid-js/web";
import IconArrowDown from "~icons/ph/arrow-down-bold";
import IconDownload from "~icons/ph/download-simple-bold";
import IconQrCode from "~icons/ph/qr-code-bold";

import Button from "~/components/ui/button";
import { usePlatform } from "~/lib/platform";

export default function DownloadButton(props: { appUrl: string }) {
  const platform = usePlatform();
  return (
    <div class="mt-8 flex min-h-24 animate-[rise_700ms_ease-out_240ms_both] flex-col items-center gap-3">
      <Switch
        fallback={
          <Button href="#download" intent="gradient-sing" size="lg">
            <IconDownload /> Download
          </Button>
        }
      >
        <Match when={platform.mobile()}>
          <Button href={`${props.appUrl}/join`} intent="gradient-lobby" size="lg">
            <IconQrCode /> Join a lobby
          </Button>
        </Match>
        <Match when={platform.desktop()}>
          {(os) => (
            <Button to={`/download/${os().id}`} intent="gradient-sing" size="lg">
              <Dynamic component={os().icon} class="text-xl" /> Download for {os().name}
            </Button>
          )}
        </Match>
      </Switch>
      <a
        href="#download"
        class="flex items-center gap-2 py-1 text-sm font-bold text-white underline-offset-4 hover:underline"
      >
        {platform.desktop() ? "Other platforms" : "Windows, macOS and Linux"} <IconArrowDown />
      </a>
    </div>
  );
}
