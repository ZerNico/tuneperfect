import type { JSX } from "@solidjs/web";
import { playlistIdOf } from "@tuneperfect/webrtc/contracts/game";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Match,
  onCleanup,
  Show,
  Switch,
  untrack,
} from "solid-js";
import IconCoverflow from "~icons/ph/cards-fill";
import IconCloudOff from "~icons/ph/cloud-slash-fill";
import IconDices from "~icons/ph/dice-five-fill";
import IconMenu from "~icons/ph/list-bold";
import IconMusic from "~icons/ph/music-notes-fill";
import IconPlaylist from "~icons/ph/playlist-fill";
import IconQueue from "~icons/ph/queue-fill";
import IconList from "~icons/ph/rows-fill";
import IconGrid from "~icons/ph/squares-four-fill";
import IconGamepadStart from "~icons/sing/gamepad-start";
import IconTabKey from "~icons/sing/tab-key";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import { choose } from "~/components/playlists/dialog";
import TitleBar from "~/components/title-bar";
import ChipButton from "~/components/ui/chip-button";
import KeyGlyph from "~/components/ui/key-glyph";
import { keyMode, useNavigation } from "~/hooks/navigation";
import {
  countActiveFilters,
  DEFAULT_FILTERS,
  type SearchFieldScope,
  type SongFilters,
  type SortOption,
  useSongFilter,
} from "~/hooks/use-song-filter";
import { t } from "~/lib/i18n";
import { groupVersions } from "~/lib/library/catalog";
import { filterFields, filterValue, poolSorts, withFilterValue } from "~/lib/library/song-filter";
import type { LibraryEntry } from "~/lib/library/types";
import { OK, STALE, useRemoteExtras } from "~/lib/remote";
import { playSound } from "~/lib/sound";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { queueStore } from "~/stores/queue-state";
import { settingsStore } from "~/stores/settings";

import { FilterButton } from "./filter-button";
import { FilterChips } from "./filter-chips";
import { FilterPopup } from "./filter-popup";
import { LibraryPopup, poolIcon } from "./library-popup";
import { MenuPopup, type MenuPopupItem } from "./menu-popup";
import { SearchButton } from "./search-button";
import { SCOPE_OPTIONS, SearchPopup } from "./search-popup";
import { adjacentArtist, createResultSelection, pageIndex } from "./selection";
import { SongCard, SongGridCard, SongRow } from "./song-card";
import { SongGrid } from "./song-grid";
import { SongScroller } from "./song-scroller";
import { SongShortcut } from "./song-shortcut";
import { type SongInfo, SongTitle } from "./song-title";

export type SongBrowserView = "grid" | "list" | "coverflow";

const VIEWS = [
  { id: "coverflow", icon: IconCoverflow, label: () => t("sing.menu.showCoverflow") },
  { id: "grid", icon: IconGrid, label: () => t("sing.menu.showGrid") },
  { id: "list", icon: IconList, label: () => t("sing.menu.showList") },
] as const;

// Keep the query and focused item when going to a round and back. A dedicated order per pool
// means a playlist always opens in its saved order, even after sorting the local library.
const [searchQuery, setSearchQuery] = createSignal("");
const [searchFieldScope, setSearchFieldScope] = createSignal<SearchFieldScope>("all");
const [filters, setFilters] = createSignal<SongFilters>({ ...DEFAULT_FILTERS });
const [orders, setOrders] = createSignal(new Map<string, SortOption>());
const pool = libraryStore.pool;
const sortOptions = () => poolSorts(pool());
const sortOption = () => orders().get(pool()) ?? sortOptions()[0]!;
const setSortOption = (value: SortOption) => {
  const id = pool();
  setOrders((previous) => new Map(previous).set(id, value));
};
const getId = (item: LibraryEntry) => item.key;
const [version, setVersion] = createSignal<string>();
let lastId: string | null = null;

/** One source for the visible song, its preview and its actions. They must all change
 * in the same update, even when a held direction skips through multiple covers. */
export function createSongSelection() {
  const items = createMemo(() => libraryStore.entries(pool()));
  const filtered = useSongFilter<LibraryEntry>({
    items,
    getId,
    searchKeys: (text, scope) => libraryStore.searchKeys(pool(), text, scope),
    voiceCount: libraryStore.voiceCount,
    sortOption,
    searchQuery,
    searchFieldScope,
    filters,
  });

  const grouped = createMemo(() => (pool() === "mixed" ? groupVersions(filtered()) : null));
  const filteredItems = createMemo(() => grouped()?.visible ?? filtered());
  const versionOf = (item: LibraryEntry) =>
    grouped()
      ?.versions.get(item.key)
      ?.find((other) => other.key === version()) ?? item;
  const { selection, select } = createResultSelection(filteredItems, lastId, getId, (id) =>
    untrack(items).some((item) => getId(item) === id),
  );
  const selectedIndex = () => selection().index;
  const selected = createMemo(() => {
    const item = selection().items[selection().index];
    return item ? versionOf(item) : null;
  });
  const versions = createMemo(() => grouped()?.versions.get(selection().id ?? ""));
  createEffect(
    () => selection().id,
    (id) => {
      if (id) lastId = id;
    },
  );

  async function pickVersion() {
    const choices = versions();
    if (!choices) return;
    const id = await choose({
      title: t("library.chooseVersion"),
      description: selected()?.title,
      selected: selected()?.key,
      items: choices.map((item) => ({
        id: item.key,
        label: item.online ? `USDB #${item.online.songId}` : t("library.localBadge"),
        hint: [item.year, item.creator].filter(Boolean).join(" · "),
      })),
    });
    if (id) setVersion(id);
  }
  return {
    items,
    filteredItems,
    selected,
    selectedIndex,
    versions,
    versionOf,
    select,
    pickVersion,
    flushSearch: filtered.flush,
  };
}

interface SongBrowserProps {
  describe: (item: LibraryEntry) => SongInfo;
  emptyLabel?: string;
  onBack: () => void;
  onConfirm: (item: LibraryEntry) => void;
  selection: ReturnType<typeof createSongSelection>;
  menuItems: MenuPopupItem[];
  onQueue: () => void;
  onToggleFavorite: (item: LibraryEntry) => void;
  onAddToQueue: (item: LibraryEntry) => void;
  queueLabel: string;
  /** Menu entries for the selected song, shown in their own group at the top of the menu. */
  songMenu: (item: LibraryEntry) => MenuPopupItem[];
  actions: (item: LibraryEntry) => JSX.Element;
  onManage: () => void;
  status: string | null;
  reconnect?: () => void;
  waiting: boolean;
  side: (item: Accessor<LibraryEntry | null>, view: SongBrowserView) => JSX.Element;
  background: JSX.Element;
}

export function SongBrowser(props: SongBrowserProps) {
  const { items, filteredItems, selected, selectedIndex, versionOf, select, flushSearch } = untrack(
    () => props.selection,
  );
  type Panel = "library" | "search" | "filter" | "menu";
  const [openPanel, setPanel] = createSignal<Panel | null>(null);
  // Leaving search applies a query still waiting for its debounce, so A never picks a stale result.
  const setOpenPanel = (panel: Panel | null) => {
    if (untrack(openPanel) === "search" && panel !== "search") flushSearch();
    setPanel(panel);
  };
  const togglePanel = (panel: Panel) => setOpenPanel(untrack(openPanel) === panel ? null : panel);
  // The list returns to Sort & Filter when it was opened from there.
  const [libraryReturn, setLibraryReturn] = createSignal<Panel | null>(null);
  const openLibrary = () => {
    setLibraryReturn(openPanel() === "filter" ? "filter" : null);
    setOpenPanel("library");
  };
  const stepLibrary = (direction: -1 | 1) => {
    const pools = libraryStore.pools();
    const index = pools.findIndex((entry) => entry.id === pool());
    const next = pools[(index + direction + pools.length) % pools.length];
    if (next) collectionsStore.setPool(next.id);
  };
  /** A saved collection: favorites, recently played or a playlist. */
  const collection = () => {
    const id = pool();
    return id === "favorites" || id === "recent" || playlistIdOf(id) !== undefined;
  };
  const openQueue = () => {
    setOpenPanel(null);
    props.onQueue();
  };

  // One shared surface, like the other chips, so the labels stay readable over preview videos.
  const tools = (item: LibraryEntry) => (
    <div class="flex h-[2.6cqw] items-center gap-x-0.5 rounded-[0.9cqw] bg-black/25 px-1 ring-1 ring-white/10 backdrop-blur-md ring-inset">
      {props.actions(item)}
    </div>
  );
  const selectedInfo = createMemo(() => {
    const item = selected();
    return item ? props.describe(item) : null;
  });

  const view = (): SongBrowserView => settingsStore.general().songSelectStyle;
  const showView = (songSelectStyle: SongBrowserView) =>
    settingsStore.saveGeneral({ ...settingsStore.general(), songSelectStyle });

  const menuItems = (): MenuPopupItem[] => {
    const item = selected();
    const song = item ? props.songMenu(item) : [];
    const screen = screenMenuItems();
    const [first, ...rest] = screen;
    return song.length && item && first
      ? [{ ...song[0]!, heading: item.title }, ...song.slice(1), { ...first, separated: true }, ...rest]
      : screen;
  };
  const screenMenuItems = (): MenuPopupItem[] => [
    {
      label: (
        <span class="flex items-center gap-2">
          <IconQueue />
          {props.queueLabel}
        </span>
      ),
      shortcut: "open-queue",
      hint: <SongShortcut action="upNext" />,
      action: props.onQueue,
    },
    {
      label: (
        <span class="flex items-center gap-2">
          <IconPlaylist />
          {t("library.playlists")}
        </span>
      ),
      action: props.onManage,
    },
    ...VIEWS.filter(({ id }) => id !== view()).map(({ id, icon: Icon, label }) => ({
      label: (
        <span class="flex items-center gap-2">
          <Icon />
          {label()}
        </span>
      ),
      action: () => showView(id),
    })),
    ...props.menuItems,
  ];
  const selectRandom = () => {
    // The grid or coverflow jumps there like after any other change of the selection.
    select(Math.floor(Math.random() * filteredItems().length));
    playSound("select");
  };

  const jump = (index: number) => {
    if (index < 0 || index === selectedIndex()) return;
    select(index);
    playSound("select");
  };
  const jumpArtist = (direction: -1 | 1) => jump(adjacentArtist(filteredItems(), selectedIndex(), direction));
  // The coverflow fits eight slots. The grid and the list measure their own page in full rows.
  const jumpPage = (direction: -1 | 1) => jump(pageIndex(selectedIndex(), filteredItems().length, 8, direction));

  const moveSort = (direction: -1 | 1) => {
    const options = sortOptions();
    const index = options.indexOf(sortOption());
    setSortOption(options[(index + direction + options.length) % options.length] ?? options[0]!);
  };

  // F6/F7 change the sort without opening the popup: the filter button shows the new one for a moment.
  const [sortFeedback, setSortFeedback] = createSignal(false);
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(feedbackTimer));
  const quickSort = (direction: -1 | 1) => {
    moveSort(direction);
    playSound("select");
    setSortFeedback(true);
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => setSortFeedback(false), 1200);
  };

  const back = () => {
    playSound("confirm");
    if (openPanel()) {
      setOpenPanel(null);
    } else if (searchQuery().trim()) {
      setSearchQuery("");
    } else if (countActiveFilters(filters()) > 0) {
      setFilters({ ...DEFAULT_FILTERS });
    } else {
      props.onBack();
    }
  };

  const backLabel = () => {
    if (openPanel())
      return t(openPanel() === "search" && keyMode() === "gamepad" ? "virtualKeyboard.done" : "common.keyHints.back");
    if (searchQuery().trim()) return t("sing.clearSearch");
    if (countActiveFilters(filters())) return t("sing.clearFilters");
    return t("common.keyHints.back");
  };
  const confirmLabel = () => {
    switch (openPanel()) {
      case "filter":
        return t("sing.change");
      case "search":
        return keyMode() === "gamepad" ? t("sing.typeKey") : t("virtualKeyboard.done");
      case "library":
      case "menu":
        return t("common.keyHints.confirm");
      default:
        return t("sing.title");
    }
  };

  const confirm = () => {
    const item = selected();
    if (item) props.onConfirm(item);
  };

  const toggle = (panel: Parameters<typeof togglePanel>[0]) => () => {
    togglePanel(panel);
    playSound("select");
  };

  useNavigation(() => ({
    actions: {
      back,
      library: () => {
        if (openPanel() === "library") setOpenPanel(null);
        else openLibrary();
        playSound("select");
      },
      // On gamepad this screen swaps the two: X picks a random song and View opens Search.
      // Other screens keep X as their search or add button, so it's swapped here, by origin.
      search: (event) => (event.origin === "gamepad" ? selected() && selectRandom() : toggle("search")()),
      "song-search": toggle("search"),
      filter: toggle("filter"),
      "song-filter": toggle("filter"),
      "previous-artist": selected() ? () => jumpArtist(-1) : null,
      "next-artist": selected() ? () => jumpArtist(1) : null,
      ...(view() === "coverflow" &&
        selected() && {
          "page-up": () => jumpPage(-1),
          "page-down": () => jumpPage(1),
        }),
      menu: toggle("menu"),
      random: (event) => (event.origin === "gamepad" ? toggle("search")() : selected() && selectRandom()),
      "song-random": () => selected() && selectRandom(),
      "sort-left": () => quickSort(-1),
      "sort-right": () => quickSort(1),
      confirm: selected() ? { up: confirm } : null,
    },
  }));

  const total = createMemo(() => (pool() === "mixed" ? groupVersions(items()).visible.length : items().length), {
    lazy: true,
  });
  const countLabel = () =>
    countActiveFilters(filters()) || searchQuery().trim()
      ? t("sing.songCount.filtered", { filtered: filteredItems().length, total: total() })
      : t(filteredItems().length === 1 ? "sing.songCount.one" : "sing.songCount.other", {
          count: filteredItems().length,
        });

  // Phones with full control type the search and pick the sort and filters directly; the pad does
  // the rest. Always, also while a popup is open: changes show in the popup at once.
  const filterOptions = createMemo(() => filterFields(items()));

  useRemoteExtras({
    layer: false,
    text: () => (props.waiting ? null : { label: t("sing.search"), value: searchQuery(), set: setSearchQuery }),
    songs: () => {
      if (props.waiting) return null;
      const item = selected();
      const info = selectedInfo();
      const currentFilters = filters();
      return {
        songActions: item
          ? {
              favorite: collectionsStore.favorite(item.ref),
              toggleFavorite: () => props.onToggleFavorite(item),
              queued: queueStore.queued(item.ref),
              addToQueue: () => props.onAddToQueue(item),
            }
          : undefined,
        sort: sortOption(),
        sorts: sortOptions().map((option) => ({ value: option, label: t(`sing.sort.${option}`) })),
        scope: searchFieldScope(),
        scopes: SCOPE_OPTIONS.map((option) => ({ value: option.value, label: option.label() })),
        setScope: (scope) => {
          const option = SCOPE_OPTIONS.find((candidate) => candidate.value === scope);
          if (!option) return STALE;
          setSearchFieldScope(option.value);
          playSound("select");
          return OK;
        },
        filters: [
          {
            id: "pool",
            label: t("library.title"),
            value: pool(),
            options: libraryStore.pools().map(({ id, label }) => ({ value: id, label })),
          },
          ...filterOptions().map((filter) => ({ ...filter, value: filterValue(currentFilters, filter.id) })),
        ],
        song:
          item && info
            ? {
                hash: info.id,
                title: info.title,
                artist: info.artist,
                ...(info.coverUrl ? { coverUrl: info.coverUrl } : {}),
              }
            : null,
        setSort: (sort) => {
          const option = sortOptions().find((candidate) => candidate === sort);
          if (!option) return STALE;
          setSortOption(option);
          playSound("select");
          return OK;
        },
        setFilter: (id, value) => {
          if (id === "pool") {
            if (value === null) return OK;
            const next = libraryStore.pools().find((p) => p.id === value);
            if (!next) return STALE;
            collectionsStore.setPool(next.id);
            return OK;
          }
          const filter = filterOptions().find((candidate) => candidate.id === id);
          if (!filter || (value !== null && !filter.options.some((option) => option.value === value))) return STALE;
          setFilters(withFilterValue(filters(), filter.id, value));
          playSound("select");
          return OK;
        },
      };
    },
  });

  return (
    <Layout
      intent="secondary"
      background={props.background}
      header={
        <div class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 items-center gap-3">
            {/* The back click closes the panel itself. Don't also dismiss it on outside mousedown. */}
            <div onMouseDown={(event) => event.stopPropagation()}>
              <TitleBar title={t("sing.songs")} onBack={back} />
            </div>
            <div class="relative flex min-w-0 items-center gap-3">
              <SearchButton
                searchQuery={searchQuery()}
                searchFieldScope={searchFieldScope()}
                onClick={() => setOpenPanel("search")}
              />
              <Show when={openPanel() === "search"}>
                <SearchPopup
                  searchQuery={searchQuery()}
                  searchFieldScope={searchFieldScope()}
                  onSearchQuery={setSearchQuery}
                  onSearchFieldScope={setSearchFieldScope}
                  onClose={() => setOpenPanel(null)}
                />
              </Show>
              <div class="relative">
                <FilterButton
                  onClick={() => setOpenPanel("filter")}
                  status={sortFeedback() ? `${t("sing.filter.sortBy")} · ${t(`sing.sort.${sortOption()}`)}` : null}
                />
                <Show when={openPanel() === "filter"}>
                  <FilterPopup
                    songs={items()}
                    filters={filters()}
                    onChange={setFilters}
                    onClose={() => setOpenPanel(null)}
                    onLibrary={openLibrary}
                    library={{ label: libraryStore.poolLabel(pool()), onStep: stepLibrary }}
                    onQueue={openQueue}
                    sort={sortOption()}
                    onSort={moveSort}
                  />
                </Show>
              </div>
              {/* No wrapper while empty: an empty item would still add a gap to the toolbar. */}
              <Show when={countActiveFilters(filters())}>
                <div class="min-w-0 overflow-hidden">
                  <FilterChips filters={filters()} onChange={setFilters} />
                </div>
              </Show>
              <div class="relative shrink-0">
                {/* Opens the library list (L, LB). Only a saved collection is worth naming here. */}
                <ChipButton
                  icon={props.status ? IconCloudOff : collection() ? poolIcon(pool()) : IconMusic}
                  label={t("library.title")}
                  hint={<SongShortcut action="library" />}
                  onClick={openLibrary}
                >
                  <Show when={collection()}>
                    <span class="max-w-[13cqw] truncate">{libraryStore.poolLabel(pool())}</span>
                    <span class="text-white/70">·</span>
                  </Show>
                  <span class={{ "text-white/70": collection() }}>{countLabel()}</span>
                </ChipButton>
                <Show when={openPanel() === "library"}>
                  <LibraryPopup
                    status={props.status}
                    reconnect={props.reconnect}
                    onManage={props.onManage}
                    onQueue={openQueue}
                    onClose={() => setOpenPanel(libraryReturn())}
                    onFilters={() => setOpenPanel("filter")}
                  />
                </Show>
              </div>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-3">
            <div class="relative">
              <ChipButton
                icon={IconMenu}
                label={t("sing.menu.title")}
                leadingHint={<KeyGlyph keyboard={IconTabKey} gamepad={IconGamepadStart} />}
                onClick={() => setOpenPanel("menu")}
              >
                {t("sing.menu.title")}
              </ChipButton>
              <Show when={openPanel() === "menu"}>
                <MenuPopup items={menuItems()} onClose={() => setOpenPanel(null)} onLibrary={openLibrary} />
              </Show>
            </div>
          </div>
        </div>
      }
      footer={
        <div class="flex justify-between">
          <KeyHints
            hints={
              !openPanel() && !selected()
                ? ["back"]
                : openPanel() === "search" && keyMode() === "keyboard"
                  ? ["back", "confirm"]
                  : ["back", "navigate", "confirm"]
            }
            backLabel={backLabel()}
            confirmLabel={confirmLabel()}
          />
          <div class="flex items-center gap-4">
            <Show when={selected()} keyed>
              {(item) => tools(item)}
            </Show>
            <ChipButton
              icon={IconDices}
              label={t("sing.random")}
              class={{ invisible: !selected() }}
              leadingHint={<SongShortcut action="random" />}
              onClick={selectRandom}
            >
              {t("sing.random")}
            </ChipButton>
          </div>
        </div>
      }
    >
      <Show
        when={filteredItems().length > 0}
        fallback={
          <div class="flex h-full items-center justify-center">
            <p class="grow text-center text-xl font-bold opacity-60">{props.emptyLabel ?? t("online.noResults")}</p>
            <div class="flex h-full">{untrack(() => props.side(selected, "coverflow"))}</div>
          </div>
        }
      >
        <Switch>
          <Match when={view() === "grid"}>
            <div class="relative flex h-full min-h-0 gap-8">
              <div class="relative -ml-8 w-1/2">
                <SongGrid
                  layout="covers"
                  items={filteredItems()}
                  selectedIndex={selectedIndex()}
                  class="absolute inset-0"
                  renderCard={(item, isSelected) => (
                    <SongGridCard
                      coverUrl={libraryStore.coverUrl(versionOf(item))}
                      title={item.title}
                      selected={isSelected()}
                      lazy={!!versionOf(item).online}
                      online={!!versionOf(item).online}
                      favorite={collectionsStore.favorite(versionOf(item).ref)}
                    />
                  )}
                  onSelect={select}
                  onConfirm={(item) => props.onConfirm(versionOf(item))}
                />
              </div>
              <div class="flex w-1/2 flex-col">
                <div class="flex min-h-[16cqw] flex-col justify-center gap-3">
                  <SongTitle song={selectedInfo()} />
                </div>
                <div class="mt-8 flex min-h-0 flex-1 gap-2">{untrack(() => props.side(selected, "grid"))}</div>
              </div>
            </div>
          </Match>
          <Match when={view() === "list"}>
            <div class="flex h-full min-h-0 gap-[2.6cqw]">
              {/* No blur: over a moving video a surface this large would be redrawn each frame. */}
              <div class="relative w-[52cqw] shrink-0 overflow-hidden rounded-[1.4cqw] bg-black/50 ring-1 ring-white/10 ring-inset">
                <SongGrid
                  layout="list"
                  items={filteredItems()}
                  selectedIndex={selectedIndex()}
                  class="absolute inset-0"
                  renderCard={(item, isSelected) => (
                    <SongRow
                      coverUrl={libraryStore.coverUrl(versionOf(item))}
                      title={item.title}
                      artist={item.artist}
                      year={versionOf(item).year?.toString()}
                      selected={isSelected()}
                      lazy={!!versionOf(item).online}
                      online={!!versionOf(item).online}
                      favorite={collectionsStore.favorite(versionOf(item).ref)}
                      queued={queueStore.queued(versionOf(item).ref)}
                      duet={(libraryStore.voiceCount(versionOf(item)) ?? 0) > 1}
                    />
                  )}
                  onSelect={select}
                  onConfirm={(item) => props.onConfirm(versionOf(item))}
                />
              </div>
              <div class="flex min-w-0 grow flex-col">
                <SongTitle song={selectedInfo()} />
                <div class="mt-[1.8cqw] flex min-h-0 w-[26cqw] flex-1 flex-col gap-3">
                  {untrack(() => props.side(selected, "list"))}
                </div>
              </div>
            </div>
          </Match>
          <Match when={view() === "coverflow"}>
            <div class="relative grid h-full grid-rows-[minmax(0,1fr)_auto]">
              <div class="relative flex min-h-0 items-center pb-8">
                <div class="flex min-w-0 grow flex-col">
                  <SongTitle song={selectedInfo()} maxWidthClass="max-w-200" />
                </div>
                <div class="flex h-full shrink-0 flex-col items-end gap-2">
                  {untrack(() => props.side(selected, "coverflow"))}
                </div>
              </div>
              <SongScroller
                items={filteredItems()}
                getId={getId}
                selectedIndex={selectedIndex()}
                // 10cqw past each stage edge, fading out there: wide windows see covers drift into the
                // letterbox instead of a hard cut. Slots shrink to match so covers stay 12cqw wide.
                itemSize={0.1}
                class="-mx-[14cqw] h-80 w-[120cqw] [mask-image:linear-gradient(90deg,transparent,black_10cqw,black_calc(100%_-_10cqw),transparent)]"
                onCenteredItemChange={(_, index) => select(index)}
                onConfirm={(item) => props.onConfirm(versionOf(item))}
              >
                {(item, _index, itemState) => (
                  <SongCard
                    coverUrl={libraryStore.coverUrl(versionOf(item))}
                    title={item.title}
                    emphasis={itemState().emphasis}
                    selected={itemState().centred}
                    lazy={!!versionOf(item).online}
                    online={!!versionOf(item).online}
                    favorite={collectionsStore.favorite(versionOf(item).ref)}
                  />
                )}
              </SongScroller>
            </div>
          </Match>
        </Switch>
      </Show>
    </Layout>
  );
}
