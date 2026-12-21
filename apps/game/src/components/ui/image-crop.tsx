import { createCrop, createDecodedImage } from "@tuneperfect/solid/crop";
import { Errored, Loading, Show } from "solid-js";
import IconMinus from "~icons/ph/minus-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconSpinner from "~icons/ph/spinner-gap-bold";
import IconF6Key from "~icons/sing/f6-key";
import IconF7Key from "~icons/sing/f7-key";
import IconGamepadLB from "~icons/sing/gamepad-lb";
import IconGamepadRB from "~icons/sing/gamepad-rb";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import TitleBar from "~/components/title-bar";
import { useNavigation } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";

import Button from "./button";
import KeyGlyph from "./key-glyph";

interface ImageCropProps {
  imageUrl: string;
  resolution?: number;
  onCrop: (croppedDataUrl: string) => void;
  onCancel: () => void;
  layer?: number;
}

/** Width and height of the exported avatar. */
const EXPORT_SIZE = 256;
const PAN_SPEED = 20;
const ZOOM_SPEED = 0.1;

export default function ImageCrop(props: ImageCropProps) {
  const image = createDecodedImage(() => props.imageUrl);
  // Back stays available even if decoding is slow or fails.
  useNavigation(() => ({
    layer: props.layer ?? 1,
    actions: {
      back: () => {
        props.onCancel();
        playSound("confirm");
      },
    },
  }));
  return (
    <Layout
      intent="popup"
      header={<TitleBar title={t("settings.sections.localPlayers.cropAvatar")} onBack={props.onCancel} />}
      footer={<KeyHints hints={["navigate", "back", "confirm"]} />}
    >
      <Errored
        fallback={
          <div class="flex grow flex-col items-center justify-center gap-6">
            <p>{t("settings.sections.localPlayers.invalidImage")}</p>
            <Button selected layer={props.layer ?? 1} onClick={props.onCancel}>
              {t("common.keyHints.back")}
            </Button>
          </div>
        }
      >
        <Loading
          fallback={
            <div class="flex grow items-center justify-center">
              <IconSpinner class="animate-spin text-5xl" />
            </div>
          }
        >
          <Show when={image()} keyed>
            {(img) => (
              <CropEditor image={img} resolution={props.resolution} layer={props.layer} onCrop={props.onCrop} />
            )}
          </Show>
        </Loading>
      </Errored>
    </Layout>
  );
}

function CropEditor(props: Pick<ImageCropProps, "resolution" | "layer" | "onCrop"> & { image: HTMLImageElement }) {
  const canvasSize = () => props.resolution ?? 512;
  let canvasRef: HTMLCanvasElement | undefined;
  const crop = createCrop(
    () => props.image,
    canvasSize,
    () => canvasRef,
  );
  const applyZoom = (direction: "in" | "out") => crop.zoom(direction === "in" ? 1 + ZOOM_SPEED : 1 - ZOOM_SPEED);
  const exportCroppedImage = () => {
    const output = crop.exportCanvas(EXPORT_SIZE);
    if (output) props.onCrop(output.toDataURL("image/webp", 0.9));
  };

  /** Arrows pan and the shoulder keys zoom, also while held; back and confirm only on the first press. */
  const held = (run: () => void) => ({ down: run, repeat: run });
  const zoom = (direction: "in" | "out") => ({
    down: () => {
      applyZoom(direction);
      playSound("select");
    },
    repeat: () => applyZoom(direction),
  });

  useNavigation(() => ({
    layer: props.layer ?? 1,
    actions: {
      left: held(() => crop.pan(PAN_SPEED, 0)),
      right: held(() => crop.pan(-PAN_SPEED, 0)),
      up: held(() => crop.pan(0, PAN_SPEED)),
      down: held(() => crop.pan(0, -PAN_SPEED)),
      "zoom-out": zoom("out"),
      "zoom-in": zoom("in"),
      confirm: () => {
        exportCroppedImage();
        playSound("confirm");
      },
    },
  }));

  let isDragging = false;
  let lastPointer = { x: 0, y: 0 };

  const handlePointerDown = (e: PointerEvent) => {
    if (!canvasRef) return;
    isDragging = true;
    canvasRef.setPointerCapture(e.pointerId);
    lastPointer = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!isDragging) return;
    const deltaX = e.clientX - lastPointer.x;
    const deltaY = e.clientY - lastPointer.y;
    crop.pan(deltaX, deltaY);
    lastPointer = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (!canvasRef) return;
    isDragging = false;
    canvasRef.releasePointerCapture(e.pointerId);
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    applyZoom(e.deltaY < 0 ? "in" : "out");
  };

  const handleZoomClick = (direction: "in" | "out") => {
    applyZoom(direction);
    playSound("select");
  };

  return (
    <div class="flex grow flex-col items-center justify-center gap-6">
      <div class="relative">
        <canvas
          ref={canvasRef}
          aria-label={t("settings.sections.localPlayers.cropAvatar")}
          width={canvasSize()}
          height={canvasSize()}
          class="aspect-square w-64 cursor-move rounded-full select-none"
          style={{ "touch-action": "none" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
        />

        <div class="pointer-events-none absolute inset-0 rounded-full border-3 border-white" />

        <div class="absolute top-1/2 -right-24 flex -translate-y-1/2 flex-col gap-2">
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/20 backdrop-blur-sm transition-[background-color,scale] hover:bg-white/30 active:scale-95"
              onClick={() => handleZoomClick("in")}
            >
              <IconPlus class="h-5 w-5 text-white" />
            </button>
            <KeyGlyph keyboard={IconF7Key} gamepad={IconGamepadRB} class="text-sm text-white/70" />
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/20 backdrop-blur-sm transition-[background-color,scale] hover:bg-white/30 active:scale-95"
              onClick={() => handleZoomClick("out")}
            >
              <IconMinus class="h-5 w-5 text-white" />
            </button>
            <KeyGlyph keyboard={IconF6Key} gamepad={IconGamepadLB} class="text-sm text-white/70" />
          </div>
        </div>
      </div>

      <Button
        class="w-full"
        gradient="gradient-settings"
        selected
        onClick={() => {
          exportCroppedImage();
          playSound("confirm");
        }}
        layer={props.layer ?? 1}
      >
        {t("settings.save")}
      </Button>
    </div>
  );
}
