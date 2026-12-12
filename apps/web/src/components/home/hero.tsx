import DownloadButton from "~/components/download-button";
import Glow from "~/components/glow";
import { cn } from "~/lib/cn";

function Note(props: { class: string; color: string; golden?: boolean; delay: number; duration: number }) {
  return (
    <div
      class={cn(
        "absolute h-[clamp(1.25rem,2.4vw,2.35rem)] rounded-full border-2 p-[3px] lg:border-[3px] lg:p-1",
        props.golden ? "border-yellow-300 bg-yellow-300/20" : "border-white bg-black/30",
        props.class,
      )}
    >
      <div
        class={cn("size-full origin-left rounded-full motion-safe:animate-[fill-note_linear_both]", props.color)}
        style={{ "animation-delay": `${props.delay}ms`, "animation-duration": `${props.duration}ms` }}
      />
    </div>
  );
}

export default function Hero(props: { appUrl: string }) {
  return (
    <section class="relative mx-auto flex min-h-[min(74svh,48rem)] max-w-[108rem] flex-col items-center gap-[clamp(1rem,3svh,2.25rem)] px-5 pt-22 pb-8 md:pt-24 md:pb-10 [@media(max-height:480px)]:pt-20">
      <Glow mode="title" strength={1.2} />
      <div aria-hidden="true" class="relative min-h-16 w-full grow [@media(max-height:480px)]:hidden">
        <Note class="bottom-0 left-[2%] w-[13%] lg:w-[6%]" color="bg-sky-500" delay={400} duration={700} />
        <Note
          class="bottom-[23%] left-[18%] w-[20%] lg:left-[9%] lg:w-[9%]"
          color="bg-sky-500"
          delay={1150}
          duration={1000}
        />
        <Note
          class="bottom-[48%] left-[41%] w-[11%] lg:left-[19.5%] lg:w-[5%]"
          color="bg-sky-500"
          delay={2200}
          duration={600}
        />
        <Note
          class="top-0 left-[55%] w-[26%] lg:left-[26%] lg:w-[11%]"
          color="bg-sky-500"
          golden
          delay={2850}
          duration={1300}
        />
        <Note class="top-[24%] right-[8%] w-[6%] max-lg:hidden" color="bg-purple-500" delay={1700} duration={800} />
      </div>
      <div class="text-center">
        <h1 class="animate-[rise_700ms_ease-out_both] text-[clamp(2.5rem,min(14vw,15svh),7.5rem)] leading-none font-black tracking-[-0.045em]">
          Tune Perfect
        </h1>
        <p class="mt-5 animate-[rise_700ms_ease-out_160ms_both] text-lg text-balance text-white/80 md:text-2xl">
          An open-source karaoke game for you and your friends.
        </p>
        <DownloadButton appUrl={props.appUrl} />
      </div>
      <div aria-hidden="true" class="relative min-h-16 w-full grow [@media(max-height:480px)]:hidden">
        <Note
          class="top-0 right-[50%] w-[16%] lg:right-[24%] lg:w-[7%]"
          color="bg-red-500"
          delay={900}
          duration={800}
        />
        <Note
          class="top-[36%] right-[35%] w-[12%] lg:right-[17%] lg:w-[5%]"
          color="bg-red-500"
          delay={1750}
          duration={600}
        />
        <Note class="right-[4%] bottom-0 w-[28%] lg:w-[11%]" color="bg-red-500" delay={2400} duration={1400} />
        <Note class="bottom-[20%] left-[12%] w-[8%] max-lg:hidden" color="bg-green-500" delay={1300} duration={900} />
      </div>
    </section>
  );
}
