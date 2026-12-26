import type { GameUsage } from "~/lib/admin";
import { t } from "~/lib/i18n";

import { Shares, Steps } from "./shares";

/** What gets used, and how. Shares of songs come first, then shares of game starts. */
export function Usage(props: { usage: GameUsage }) {
  const of = (event: string) => props.usage[event] ?? {};
  const count = (event: string, ...values: string[]) =>
    values.reduce((total, value) => total + (of(event)[value] ?? 0), 0);
  const total = (event: string) => Object.values(of(event)).reduce((sum, value) => sum + value, 0);
  const songs = () => total("round.difficulty");
  const starts = () => count("game.start", "all");
  const steps = (event: string) => Object.entries(of(event)).map(([label, count]) => ({ label, count }));

  return (
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Shares
        title={t("admin.usage.songs")}
        of={t("admin.usage.ofSongs")}
        total={songs()}
        sorted
        shares={[
          { label: t("admin.usage.twoSingers"), count: count("round.singers", "2", "3", "4") },
          { label: t("admin.usage.phones"), count: count("round.microphones", "phones", "both") },
          { label: t("admin.usage.queue"), count: count("round.from", "queue") },
          { label: t("admin.usage.versus"), count: count("round.from", "versus") },
          { label: t("admin.usage.ticTacToe"), count: count("round.from", "tic-tac-toe") },
          { label: t("admin.usage.scrolling"), count: count("round.view", "scrolling") },
          { label: t("admin.usage.duet"), count: count("round.parts", "duet") },
          { label: t("admin.usage.medley"), count: count("round.type", "medley") },
          { label: t("admin.usage.shortened"), count: count("round.type", "medium", "short") },
        ]}
      />
      <Shares
        title={t("admin.usage.features")}
        of={t("admin.usage.ofStarts")}
        total={starts()}
        sorted
        shares={[
          { label: t("admin.usage.usdb"), count: count("game.feature", "usdb") },
          { label: t("admin.usage.songRequest"), count: count("game.feature", "song-request") },
          { label: t("admin.usage.phoneRemote"), count: count("game.feature", "phone-remote") },
          { label: t("admin.usage.favorites"), count: count("game.feature", "favorites") },
          { label: t("admin.usage.playlistImport"), count: count("game.feature", "playlist-import") },
          { label: t("admin.usage.playlistExport"), count: count("game.feature", "playlist-export") },
        ]}
      />
      <div class="flex flex-col gap-3">
        <Shares
          title={t("admin.usage.difficulty")}
          of={t("admin.usage.ofSongs")}
          total={songs()}
          shares={(["easy", "medium", "hard"] as const).map((level) => ({
            label: t(`admin.usage.levels.${level}`),
            count: count("round.difficulty", level),
          }))}
        />
        <Shares
          title={t("admin.usage.end")}
          of={t("admin.usage.ofEnded")}
          total={total("round.end")}
          shares={[{ label: t("admin.usage.finished"), count: count("round.end", "finished") }]}
        />
      </div>
      <Steps
        title={t("admin.usage.songsPerStart")}
        of={t("admin.usage.ofStartsReaching")}
        total={starts()}
        shares={steps("game.songs").map((step) => ({ ...step, label: `${step.label}+` }))}
      />
      <Steps
        title={t("admin.usage.singers")}
        of={t("admin.usage.ofSongs")}
        total={songs()}
        shares={steps("round.singers")}
      />
      <Steps
        title={t("admin.usage.library")}
        of={t("admin.usage.ofStarts")}
        total={total("game.library")}
        shares={steps("game.library").map((step) => ({
          ...step,
          label: step.label.replace("1000-4999", "1k-5k").replace("5000+", "5k+"),
        }))}
      />
      <Shares
        title={t("admin.usage.systems")}
        of={t("admin.usage.ofStarts")}
        total={total("game.system")}
        sorted
        shares={[
          { label: "Windows", count: count("game.system", "windows-x64", "windows-arm64") },
          { label: t("admin.usage.macApple"), count: count("game.system", "macos-arm64") },
          { label: t("admin.usage.macIntel"), count: count("game.system", "macos-x64") },
          { label: "Linux", count: count("game.system", "linux-x64", "linux-arm64") },
        ]}
      />
      <Shares
        title={t("admin.usage.songList")}
        of={t("admin.usage.ofStarts")}
        total={total("game.song-list")}
        shares={(["coverflow", "grid", "list"] as const).map((style) => ({
          label: t(`admin.usage.songLists.${style}`),
          count: count("game.song-list", style),
        }))}
      />
      <Shares
        title={t("admin.usage.setup")}
        of={t("admin.usage.ofStarts")}
        total={total("game.language")}
        shares={[
          { label: t("admin.usage.german"), count: count("game.language", "de") },
          { label: t("admin.usage.reducedEffects"), count: count("game.effects", "reduced") },
          { label: t("admin.usage.noMicrophone"), count: count("game.microphones", "0") },
        ]}
      />
    </div>
  );
}
