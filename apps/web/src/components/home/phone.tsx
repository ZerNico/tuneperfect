import { cn } from "cn";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import IconCheckCircle from "~icons/ph/check-circle-fill";
import IconConfetti from "~icons/ph/confetti-fill";
import IconGear from "~icons/ph/gear-fill";
import IconMicrophone from "~icons/ph/microphone-stage-fill";
import IconQrCode from "~icons/ph/qr-code-bold";
import IconUserCircle from "~icons/ph/user-circle-fill";
import IconUsersThree from "~icons/ph/users-three-fill";

import Glow from "~/components/glow";
import { clamp, prefersReducedMotion, useFrame, useInView } from "~/lib/motion";

import SingScreen from "./sing-screen";

const CODE = "K7QM4XRT";
const JOIN_URL = "app.tuneperfect.org/join";
const HOST = { name: "Nina", color: "var(--color-orange-500)" };
const GUESTS = [
  { name: "Rimuru", color: "var(--color-purple-500)" },
  { name: "Max", color: "var(--color-teal-500)" },
  { name: "Steve", color: "var(--color-orange-400)" },
];
/** One guest joining: typing the code, tapping Join, showing up in the game. */
const JOIN_MS = 5500;
const LOBBY_MS = GUESTS.length * JOIN_MS;
const CYCLE_MS = LOBBY_MS + 6000;
const TYPE_START = 600;
const KEY_MS = 160;
const TYPED_AT = TYPE_START + CODE.length * KEY_MS;

export default function Phone() {
  const [element, setElement] = createSignal<HTMLDivElement>();
  const inView = useInView(element, "0px");
  const [time, setTime] = createSignal(3600);
  let reduced = true;
  onSettled(() => {
    reduced = prefersReducedMotion();
  });
  useFrame(
    (elapsed) => setTime(elapsed % CYCLE_MS),
    () => !reduced && inView(),
  );

  const singing = () => time() >= LOBBY_MS;
  const round = createMemo(() => Math.min(GUESTS.length - 1, Math.floor(time() / JOIN_MS)));
  const local = () => time() - round() * JOIN_MS;
  const guest = () => GUESTS[round()]!;
  const typed = () => clamp(Math.floor((local() - TYPE_START) / KEY_MS), 0, CODE.length);
  const pressing = () => local() > TYPED_AT + 150 && local() < TYPED_AT + 450;
  const joined = () => local() > TYPED_AT + 900;
  const arrived = createMemo(() => local() > TYPED_AT + 1200);
  const players = createMemo(() => [HOST, ...GUESTS.slice(0, round() + (arrived() ? 1 : 0))]);
  const toast = () => arrived() && local() < TYPED_AT + 3400;

  return (
    <div ref={setElement} class="relative pb-[14%]" aria-hidden="true">
      <div class="[container-type:inline-size] relative isolate aspect-video overflow-hidden rounded-[18px] bg-[#16162c] shadow-2xl ring-1 ring-white/10">
        <Show
          when={singing()}
          fallback={
            <>
              <Glow mode="lobby" strength={1.4} />
              <span class="absolute top-[6cqw] left-[5cqw] text-[3.6cqw] font-bold">Tune Perfect</span>
              <div class="absolute top-[5.5cqw] right-[5cqw] flex gap-[1cqw]">
                <For each={players()}>
                  {(player) => (
                    <span
                      class="flex size-[4.2cqw] animate-[pop_0.3s_ease-out_both] items-center justify-center rounded-full text-[1.8cqw] font-bold"
                      style={{ background: player.color }}
                    >
                      {player.name[0]}
                    </span>
                  )}
                </For>
              </div>
              <div class="absolute top-[15cqw] right-[5cqw] flex items-center gap-[2cqw]">
                <div class="flex flex-col items-end gap-[0.8cqw]">
                  <span class="text-[1.3cqw] font-bold tracking-[0.2em] text-white/60">JOIN LOBBY</span>
                  <span class="rounded-[0.8cqw] bg-white px-[1.2cqw] py-[0.6cqw] text-[3.6cqw] font-bold tracking-wider text-[#101024]">
                    {CODE}
                  </span>
                  <span class="text-[1.2cqw] text-white/60">{JOIN_URL}</span>
                </div>
                <div class="w-[13cqw] rounded-[1.2cqw] bg-white p-[1.2cqw]">
                  <IconQrCode class="size-full text-[#101024]" />
                </div>
              </div>
              <div class="absolute right-[5cqw] bottom-[9cqw] left-[5cqw] grid h-[17cqw] grid-cols-[2fr_1fr_1fr_1fr] gap-[1.5cqw] text-[6cqw]">
                <div class="flex items-center justify-end rounded-[1.6cqw] bg-linear-to-b from-green-400 to-teal-600 pr-[4cqw] outline-[0.3cqw] outline-white">
                  <IconMicrophone />
                </div>
                <div class="grid place-items-center rounded-[1.6cqw] bg-linear-to-b from-pink-500 to-purple-600 opacity-55">
                  <IconConfetti />
                </div>
                <div class="grid place-items-center rounded-[1.6cqw] bg-linear-to-b from-yellow-400 to-orange-500 opacity-55">
                  <IconUsersThree />
                </div>
                <div class="grid place-items-center rounded-[1.6cqw] bg-linear-to-b from-cyan-400 to-blue-500 opacity-55">
                  <IconGear />
                </div>
              </div>
              <Show when={toast()}>
                <div class="absolute bottom-[2.5cqw] left-1/2 flex -translate-x-1/2 animate-[rise_0.3s_ease-out_both] items-center gap-[1cqw] rounded-[1cqw] bg-black/75 px-[1.6cqw] py-[1cqw] text-[1.6cqw] font-bold whitespace-nowrap">
                  <span class="size-[2.4cqw] rounded-full" style={{ background: guest().color }} />
                  {guest().name} joined the lobby
                </div>
              </Show>
            </>
          }
        >
          <div class="absolute inset-0 animate-[rise_0.35s_ease-out_both]">
            <SingScreen />
          </div>
        </Show>
      </div>
      <div class="[container-type:inline-size] absolute bottom-0 -left-2 w-[27%] sm:-left-4 lg:-left-8">
        <div class="rounded-[13cqw] bg-black p-[2.4cqw] shadow-2xl ring-1 ring-white/15">
          <div class="relative flex aspect-[9/19] flex-col overflow-hidden rounded-[11cqw] bg-linear-to-b from-[#2a2147] to-[#15142b] px-[7cqw] pt-[14cqw]">
            <Show when={!singing()} fallback={<Mic active={inView()} />}>
              <Show
                when={joined()}
                fallback={
                  <>
                    <span class="text-[9cqw] leading-tight font-bold">Join a game</span>
                    <span class="mt-[1cqw] text-[4.2cqw] text-white/60">Enter the code shown in the game</span>
                    <div class="mt-[7cqw] grid grid-cols-8 gap-[1.6cqw]">
                      <For each={CODE.split("")} keyed={false}>
                        {(char, index) => (
                          <span
                            class={cn(
                              "flex aspect-[3/4] items-center justify-center rounded-[1.8cqw] text-[5.5cqw] font-bold",
                              index < typed() ? "bg-white text-[#101024]" : "bg-white/8",
                              index === typed() && "ring-2 ring-white",
                            )}
                          >
                            {index < typed() ? char() : ""}
                          </span>
                        )}
                      </For>
                    </div>
                    <span
                      class={cn(
                        "mt-[7cqw] flex h-[13cqw] items-center justify-center rounded-[3cqw] bg-linear-to-r from-yellow-400 to-orange-500 text-[5cqw] font-bold transition-transform duration-150",
                        pressing() && "scale-95 brightness-90",
                      )}
                    >
                      Join
                    </span>
                    <span class="mt-[5cqw] text-center text-[3.6cqw] text-white/40">or</span>
                    <span class="mt-[4cqw] flex h-[13cqw] items-center justify-center gap-[2cqw] rounded-[3cqw] bg-white/10 text-[4.6cqw] font-bold">
                      <IconQrCode /> Scan QR code
                    </span>
                  </>
                }
              >
                <div class="flex animate-[rise_0.35s_ease-out_both] flex-col">
                  <span class="flex items-center gap-[2cqw]">
                    <span class="text-[9cqw] font-bold">Lobby</span>
                    <span class="rounded-[1.4cqw] bg-white px-[1.6cqw] py-[0.8cqw] text-[3.4cqw] font-bold text-[#101024]">
                      {CODE}
                    </span>
                  </span>
                  <span class="mt-[1cqw] flex items-center gap-[1.5cqw] text-[4cqw] text-white/70">
                    <IconCheckCircle class="text-green-400" /> Connected to the game
                  </span>
                  <span class="mt-[7cqw] mb-[2.5cqw] text-[3.4cqw] font-bold tracking-widest text-white/45">
                    PLAYERS
                  </span>
                  <For each={players()}>
                    {(player) => (
                      <span class="mb-[2cqw] flex items-center gap-[3cqw] rounded-[3cqw] bg-white/7 p-[2.5cqw] text-[4.6cqw] font-bold">
                        <span class="size-[8cqw] rounded-full" style={{ background: player.color }} />
                        {player.name}
                        <Show when={player.name === guest().name}>
                          <span class="ml-auto rounded-[1.2cqw] bg-white px-[1.4cqw] py-[0.6cqw] text-[3cqw] text-[#101024]">
                            YOU
                          </span>
                        </Show>
                      </span>
                    )}
                  </For>
                </div>
              </Show>
              <div class="absolute inset-x-0 bottom-0 flex h-[16cqw] items-center justify-around bg-black/40 text-[6cqw] text-white/50">
                <span class="rounded-[2.4cqw] bg-linear-to-r from-yellow-400 to-orange-500 px-[3cqw] py-[1cqw] text-white">
                  <IconMicrophone />
                </span>
                <IconUsersThree />
                <IconUserCircle />
              </div>
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
}

function Mic(props: { active: boolean }) {
  return (
    <div class="absolute inset-0 flex animate-[rise_0.35s_ease-out_both] flex-col items-center justify-center bg-[#0d0f1e] px-[6cqw] text-center">
      <div class="relative mb-[11cqw] grid size-[56cqw] place-items-center">
        <div
          class="absolute inset-0 rounded-full bg-red-500/45 blur-[7cqw] motion-safe:animate-[mic-level_2.8s_ease-in-out_infinite]"
          style={{ "animation-play-state": props.active ? "running" : "paused" }}
        />
        <span class="relative grid size-full place-items-center rounded-full bg-red-500 text-[27cqw]">
          <IconMicrophone />
        </span>
      </div>
      <span class="text-[10cqw] font-black">Sing!</span>
      <span class="mt-[2cqw] text-[4.5cqw] text-balance text-white/70">
        Hold the phone close to your mouth and keep this screen open.
      </span>
    </div>
  );
}
