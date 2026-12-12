import type { JSX } from "@solidjs/web";
import IconQrCode from "~icons/ph/qr-code-bold";

import Glow, { type Mode } from "~/components/glow";
import Button from "~/components/ui/button";
import { cn } from "~/lib/cn";

import PartyScreen from "./party-screen";
import Phone from "./phone";
import Reveal from "./reveal";
import Screen, { SHOTS } from "./screen";
import SingScreen from "./sing-screen";

interface RowProps {
  id?: string;
  mode: Mode;
  title: string;
  children: JSX.Element;
  media: JSX.Element;
  flip?: boolean;
}

function Row(props: RowProps) {
  return (
    <section id={props.id} class="relative scroll-mt-16 px-5 py-12 md:py-20">
      <Glow mode={props.mode} strength={0.55} />
      <div
        class={cn(
          "mx-auto grid max-w-2xl items-center gap-8 lg:max-w-6xl lg:gap-16",
          props.flip ? "lg:grid-cols-[1fr_1.45fr]" : "lg:grid-cols-[1.45fr_1fr]",
        )}
      >
        <Reveal class={props.flip ? "lg:order-2" : undefined}>{props.media}</Reveal>
        <Reveal
          delay={100}
          class={cn("flex flex-col items-start gap-5 text-lg text-white/75", props.flip && "lg:order-1")}
        >
          <h2 class="text-4xl leading-[1.05] font-black tracking-tight text-balance text-white md:text-5xl">
            {props.title}
          </h2>
          {props.children}
        </Reveal>
      </div>
    </section>
  );
}

export default function Features(props: { appUrl: string }) {
  return (
    <>
      <section id="sing" class="relative mx-auto max-w-5xl scroll-mt-20 px-5 pb-12 text-center md:pb-20">
        <Glow mode="title" strength={0.85} />
        <Screen>
          <SingScreen />
        </Screen>
        <Reveal class="mt-8 md:mt-12">
          <h2 class="text-4xl font-black tracking-tight md:text-5xl">Hit the notes</h2>
          <p class="mx-auto mt-4 max-w-xl text-lg text-balance text-white/75">
            Follow the lyrics and watch the notes fill up as you sing. Play solo or sing together, each in your own
            lane.
          </p>
        </Reveal>
      </section>

      <Row id="phone" mode="lobby" title="Friends join from their phone" media={<Phone />} flip>
        <p>
          Sign in on your phone and enter the lobby code or scan the QR code in the game. You can even use your phone as
          a microphone.
        </p>
        <Button href={`${props.appUrl}/join`} intent="gradient-lobby">
          <IconQrCode /> Join a lobby
        </Button>
      </Row>

      <Row id="party" mode="party" title="Party modes" media={<PartyScreen />}>
        <p>Go one on one in Versus, or split into two teams and sing for squares in Tic Tac Toe.</p>
      </Row>

      <Row
        mode="settings"
        title="Bring your own songs"
        media={<Screen src={SHOTS.select} alt="The song browser in Tune Perfect" />}
        flip
      >
        <p>Add a folder of UltraStar songs to Tune Perfect and pick a track from your collection.</p>
      </Row>
    </>
  );
}
