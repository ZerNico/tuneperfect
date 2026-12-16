import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { createMemo, createSignal, For, Show, untrack } from "solid-js";
import IconTriangleLeft from "~icons/ph/caret-left-fill";
import IconTriangleRight from "~icons/ph/caret-right-fill";

import Layout from "~/components/layout";
import { select, type MenuItem } from "~/components/menu";
import Menu from "~/components/menu";
import { PartySetup, PartySetupHints, usePartyDraw, usePartySource } from "~/components/party/song-pool";
import MarkGlyph from "~/components/tic-tac-toe/mark-glyph";
import TitleBar from "~/components/title-bar";
import Avatar from "~/components/ui/avatar";
import MenuRow from "~/components/ui/menu-row";
import Panel from "~/components/ui/panel";
import { useNavigation } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { buildDuelPlayers, partyUsers, slotColor, validatePartyStart } from "~/lib/party/common";
import { boardDrawSize } from "~/lib/party/song-pool";
import { canSingOnPhone } from "~/lib/phone-mic/spots";
import { lobbyQueryOptions, queryDataOr } from "~/lib/queries";
import { notify } from "~/lib/toast";
import type { User } from "~/lib/types";
import { getColorVar } from "~/lib/utils/color";
import {
  defaultWinLength,
  GRID_SIZES,
  type Mark,
  type SingerMode,
  type Team,
  ticTacToeStore,
  winLengthOptions,
} from "~/stores/party/tic-tac-toe";

type Assignment = Mark | "none";

// Columns in visual order: Team X | Unassigned | Team O.
const ASSIGNMENT_COLUMNS: { value: Assignment; mark: Mark | null }[] = [
  { value: "x", mark: "x" },
  { value: "none", mark: null },
  { value: "o", mark: "o" },
];

// Cycle order matches the column layout so left/right moves through the same sequence.
const ASSIGNMENT_ORDER: Assignment[] = ASSIGNMENT_COLUMNS.map((column) => column.value);

const assignmentLabel = (value: Assignment): string =>
  value === "x"
    ? t("party.ticTacToe.teamX")
    : value === "o"
      ? t("party.ticTacToe.teamO")
      : t("party.ticTacToe.unassigned");

export default function TicTacToeSettingsScreen() {
  const navigate = useNavigate();
  const onBack = () => navigate({ to: "/party" });

  const lobbyQuery = useQuery(() => lobbyQueryOptions());

  // Online players join the list once the lobby is there; local players are usable right away.
  const users = createMemo<User[]>(() => partyUsers(queryDataOr(lobbyQuery, null)?.users));

  // Start from the last game's options and teams (defaults when there is none), so Restart keeps them.
  const last = untrack(() => ticTacToeStore.state());
  const [assignments, setAssignments] = createSignal<Record<User["id"], Assignment>>(
    Object.fromEntries(last.teams.flatMap((team) => team.players.map((player) => [player.id, team.mark]))),
  );
  const [gridSize, setGridSize] = createSignal(last.gridSize);
  // Follows the grid size: that grid's default (the last game's for its grid), still changeable after.
  const [winLength, setWinLength] = createSignal(() =>
    gridSize() === last.gridSize ? last.winLength : defaultWinLength(gridSize()),
  );
  const [singerMode, setSingerMode] = createSignal<SingerMode>(last.singerMode);

  const pool = usePartySource(last.playing ? last.pool.source : undefined, () => gridSize() ** 2);
  const { draw, Loading } = usePartyDraw();

  const getAssignment = (user: User): Assignment => assignments()[user.id] ?? "none";

  const setAssignment = (user: User, assignment: Assignment) => {
    setAssignments((prev) => ({ ...prev, [user.id]: assignment }));
  };

  const cycleAssignment = (user: User, direction: "left" | "right") => {
    const current = getAssignment(user);
    const currentIndex = ASSIGNMENT_ORDER.indexOf(current);
    const length = ASSIGNMENT_ORDER.length;
    const nextIndex = direction === "right" ? (currentIndex + 1) % length : (currentIndex - 1 + length) % length;
    setAssignment(user, ASSIGNMENT_ORDER[nextIndex] ?? "none");
  };

  const teamColor = (mark: Mark) => slotColor(mark === "x" ? 0 : 1);

  const startGame = () => {
    if (!validatePartyStart(users(), "ticTacToe")) return;

    const teamXPlayers = users().filter((user) => getAssignment(user) === "x");
    const teamOPlayers = users().filter((user) => getAssignment(user) === "o");

    if (teamXPlayers.length === 0 || teamOPlayers.length === 0) {
      notify({ message: t("party.ticTacToe.teamNeedsPlayer"), intent: "error" });
      return;
    }

    // Random rotation must support every matchup. Manual selection needs at least one valid pair.
    const representative = (team: User[]) => {
      const preferred = singerMode() === "manual" ? canSingOnPhone : (user: User) => !canSingOnPhone(user);
      return team.find(preferred) ?? team[0]!;
    };
    if (!buildDuelPlayers(representative(teamXPlayers), representative(teamOPlayers), "ticTacToe")) return;

    const teams: [Team, Team] = [
      { mark: "x", players: teamXPlayers, order: [], rotationIndex: 0 },
      { mark: "o", players: teamOPlayers, order: [], rotationIndex: 0 },
    ];

    const options = { gridSize: gridSize(), winLength: winLength(), singerMode: singerMode() };
    void draw(pool.source(), boardDrawSize(options.gridSize), (songs) => {
      ticTacToeStore.startGame(teams, songs, options);
      navigate({ to: "/party/tic-tac-toe" });
    });
  };

  const teamSize = (assignment: Assignment) => users().filter((user) => getAssignment(user) === assignment).length;

  // A round already in progress: only offer continuing it or restarting (which clears it and reopens the options).
  // Decided on entry and after a restart, not live: starting sets `playing`, which would otherwise swap the
  // menu to Continue/Restart while this page is still transitioning out.
  const [resuming, setResuming] = createSignal(untrack(() => ticTacToeStore.state().playing));

  const menuItems = (): MenuItem[] => {
    if (resuming()) {
      return [
        {
          type: "button",
          label: t("party.ticTacToe.continue"),
          action: () => navigate({ to: "/party/tic-tac-toe" }),
        },
        {
          type: "button",
          label: t("party.ticTacToe.restart"),
          action: () => {
            ticTacToeStore.reset();
            setResuming(false);
          },
        },
      ];
    }

    return [
      ...pool.items(),
      select({
        label: t("party.ticTacToe.gridSize"),
        value: () => gridSize(),
        options: [...GRID_SIZES],
        onChange: (value) => setGridSize(value),
        renderValue: (value) => <span>{value !== null ? `${value} x ${value}` : "?"}</span>,
      }),
      select({
        label: t("party.ticTacToe.winLength"),
        value: () => winLength(),
        options: winLengthOptions(gridSize()),
        onChange: (value) => setWinLength(value),
        renderValue: (value) => <span>{value !== null ? String(value) : "?"}</span>,
      }),
      select({
        label: t("party.ticTacToe.singerSelection"),
        value: () => singerMode(),
        options: ["random", "manual"],
        onChange: (value) => setSingerMode(value as SingerMode),
        renderValue: (value) => (
          <span>{value === "manual" ? t("party.ticTacToe.singerManual") : t("party.ticTacToe.singerRandom")}</span>
        ),
      }),
      ...users().map((user): MenuItem => ({
        type: "custom",
        interactive: true,
        render: (ctx) => (
          <TeamAssignmentRow
            user={user}
            assignment={getAssignment(user)}
            selected={ctx.selected()}
            gradient={ctx.gradient()}
            teamColor={teamColor}
            teamSize={teamSize}
            onCycle={(direction) => cycleAssignment(user, direction)}
            onSelect={(assignment) => setAssignment(user, assignment)}
          />
        ),
      })),
      {
        type: "button",
        label: t("party.ticTacToe.start"),
        action: startGame,
      },
    ];
  };

  return (
    <Layout
      intent="secondary"
      header={<TitleBar title={t("party.ticTacToe.title")} onBack={onBack} />}
      footer={<PartySetupHints picking={pool.picking()} />}
    >
      <PartySetup pool={pool} board={gridSize()}>
        <Menu items={menuItems()} onBack={onBack} gradient="gradient-party" />
      </PartySetup>
      <Loading />
    </Layout>
  );
}

interface TeamAssignmentRowProps {
  user: User;
  assignment: Assignment;
  selected: boolean;
  gradient: string;
  teamColor: (mark: Mark) => string;
  teamSize: (assignment: Assignment) => number;
  onCycle: (direction: "left" | "right") => void;
  onSelect: (assignment: Assignment) => void;
}

/** A player's row: the player on the left, an X · Unassigned · O switch on the right. */
function TeamAssignmentRow(props: TeamAssignmentRowProps) {
  // Only left/right cycle the team; up/down stay with the Menu to move between players.
  useNavigation(() => ({
    enabled: props.selected,
    actions: {
      left: () => props.onCycle("left"),
      right: () => props.onCycle("right"),
    },
  }));

  return (
    <MenuRow
      selected={props.selected}
      gradient={props.gradient}
      label={
        <span class="flex min-w-0 items-center gap-3">
          <Avatar user={props.user} class="size-8 shrink-0" />
          <span class="truncate">{props.user.username ?? "?"}</span>
        </span>
      }
    >
      <div class="flex w-full items-center gap-4">
        <button type="button" class="cursor-pointer text-2xl" onClick={() => props.onCycle("left")}>
          <IconTriangleLeft />
        </button>
        <div class="grid grow grid-cols-3 gap-1.5">
          <For each={ASSIGNMENT_COLUMNS}>
            {(column) => {
              const active = () => props.assignment === column.value;
              return (
                <Panel
                  as="button"
                  type="button"
                  class={cn(
                    "flex h-10 min-w-0 cursor-pointer items-center justify-center gap-2 px-2 text-sm font-bold transition-opacity",
                    { "opacity-50 hover:opacity-80": !active() },
                  )}
                  surface={[
                    "rounded-[0.5cqw] transition-colors",
                    { "bg-black/25": !active(), "bg-white/20": active() && !column.mark },
                  ]}
                  surfaceStyle={
                    active() && column.mark
                      ? {
                          background: `linear-gradient(90deg, ${getColorVar(props.teamColor(column.mark), 500)}, ${getColorVar(props.teamColor(column.mark), 700)})`,
                        }
                      : undefined
                  }
                  onClick={() => props.onSelect(column.value)}
                >
                  <Show when={column.mark}>
                    {(mark) => (
                      <MarkGlyph mark={mark()} color={props.teamColor(mark())} class="size-[1.6cqw] shrink-0" />
                    )}
                  </Show>
                  <span class="truncate">{assignmentLabel(column.value)}</span>
                  {/* Always shown (faded at 0), so the label never shifts when a team gets its first player */}
                  <Show when={column.mark}>
                    <span
                      class={cn("rounded-[0.3cqw] bg-black/25 px-1.5 text-xs tabular-nums transition-opacity", {
                        "opacity-40": props.teamSize(column.value) === 0,
                      })}
                    >
                      {props.teamSize(column.value)}
                    </span>
                  </Show>
                </Panel>
              );
            }}
          </For>
        </div>
        <button type="button" class="cursor-pointer text-2xl" onClick={() => props.onCycle("right")}>
          <IconTriangleRight />
        </button>
      </div>
    </MenuRow>
  );
}
