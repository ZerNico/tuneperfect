import { createCrop, createDecodedImage } from "@tuneperfect/solid/crop";
import IconMinus from "~icons/ph/minus-bold";
import IconPlus from "~icons/ph/plus-bold";

import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

import Button from "./button";

interface ImageCropProps {
  imageUrl: string;
  resolution?: number;
  onCrop: (croppedBlob: Blob) => void;
  onCancel: () => void;
  class?: string;
}

/** The gesture in progress. Not reactive: only the crop it produces is drawn. */
type Gesture =
  | { type: "none" }
  | { type: "drag"; lastPointer: { x: number; y: number } }
  | { type: "pinch"; lastPinch: { distance: number; center: { x: number; y: number } } };

/**
 * Crops a picture to a square. Until the picture is decoded the editor isn't there (wrap it in `<Loading>`), and a
 * picture the browser can't decode throws to the nearest `<Errored>`.
 */
export default function ImageCrop(props: ImageCropProps) {
  const canvasSize = () => props.resolution ?? 1024;
  let canvasRef: HTMLCanvasElement | undefined;

  const image = createDecodedImage(() => props.imageUrl);
  const crop = createCrop(image, canvasSize, () => canvasRef);
  let gesture: Gesture = { type: "none" };

  const getDisplayRatio = () => {
    if (!canvasRef) return 2;
    return canvasSize() / canvasRef.getBoundingClientRect().width;
  };

  const applyZoom = (factor: number, x: number, y: number) => {
    const ratio = getDisplayRatio();
    crop.zoom(factor, x * ratio, y * ratio);
  };

  const getPointerPos = (event: PointerEvent | MouseEvent) => {
    if (!canvasRef) return { x: 0, y: 0 };
    const rect = canvasRef.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const getPinchInfo = (touches: TouchList) => {
    const [touch1, touch2] = touches;
    if (!canvasRef || !touch1 || !touch2 || touches.length !== 2) return;
    const rect = canvasRef.getBoundingClientRect();
    const dx = touch1.clientX - touch2.clientX;
    const dy = touch1.clientY - touch2.clientY;
    return {
      distance: Math.sqrt(dx * dx + dy * dy),
      center: {
        x: (touch1.clientX + touch2.clientX) / 2 - rect.left,
        y: (touch1.clientY + touch2.clientY) / 2 - rect.top,
      },
    };
  };

  // Pointer event handlers for drag operations
  const handlePointerStart = (event: PointerEvent) => {
    event.preventDefault();
    if (!canvasRef) return;

    canvasRef.setPointerCapture(event.pointerId);
    gesture = { type: "drag", lastPointer: getPointerPos(event) };
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (gesture.type !== "drag") return;

    event.preventDefault();
    const pointer = getPointerPos(event);
    const ratio = getDisplayRatio();
    crop.pan((pointer.x - gesture.lastPointer.x) * ratio, (pointer.y - gesture.lastPointer.y) * ratio);
    gesture.lastPointer = pointer;
  };

  const handlePointerEnd = (event: PointerEvent) => {
    if (!canvasRef) return;

    canvasRef.releasePointerCapture(event.pointerId);
    gesture = { type: "none" };
  };

  // Touch event handlers for pinch-to-zoom
  const handleTouchStart = (event: TouchEvent) => {
    const lastPinch = getPinchInfo(event.touches);
    if (!lastPinch) return;
    event.preventDefault();
    gesture = { type: "pinch", lastPinch };
  };

  const handleTouchMove = (event: TouchEvent) => {
    if (gesture.type !== "pinch") return;
    const pinchInfo = getPinchInfo(event.touches);
    if (!pinchInfo) return;

    event.preventDefault();
    const scaleChange = gesture.lastPinch.distance ? pinchInfo.distance / gesture.lastPinch.distance : 1;
    applyZoom(scaleChange, pinchInfo.center.x, pinchInfo.center.y);
    gesture.lastPinch = pinchInfo;
  };

  const handleTouchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) gesture = { type: "none" };
  };

  const handleWheel = (event: WheelEvent) => {
    event.preventDefault();
    if (!canvasRef) return;

    const rect = canvasRef.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;
    applyZoom(Math.exp(event.deltaY < 0 ? 0.1 : -0.1), mouseX, mouseY);
  };

  const handleZoomButtonClick = (direction: "in" | "out") => crop.zoom(direction === "in" ? 1.25 : 0.8);

  const exportCroppedImage = () => {
    const onCrop = props.onCrop;
    crop.exportCanvas(512)?.toBlob((blob) => blob && onCrop(blob), "image/webp", 1.0);
  };

  return (
    <div class={cn("flex flex-col gap-4", props.class)}>
      <div class="flex flex-col items-center gap-4">
        <div class="relative">
          <canvas
            ref={canvasRef}
            aria-label={t("editProfile.cropImage")}
            width={canvasSize()}
            height={canvasSize()}
            class="aspect-square w-full cursor-move rounded-[16px] ring-1 ring-white/10 select-none"
            style={{ "touch-action": "none" }}
            onPointerDown={handlePointerStart}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onWheel={handleWheel}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          />

          <div
            class="pointer-events-none absolute inset-0 h-full w-full rounded-[16px]"
            style={{ background: "radial-gradient(circle at center, transparent 70%, rgba(0, 0, 0, 0.6) 70%)" }}
          />

          <div class="pointer-events-none absolute inset-0 h-full w-full rounded-full border-3 border-white" />

          <div class="absolute top-1/2 right-3 flex -translate-y-1/2 flex-col gap-2">
            <button
              type="button"
              aria-label={t("imageCrop.zoomIn")}
              class="flex size-10 cursor-pointer items-center justify-center rounded-[10px] bg-black/60 text-lg backdrop-blur-sm transition-[scale,background-color,opacity] hover:bg-black/70 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => handleZoomButtonClick("in")}
              disabled={crop.scale() >= 5}
            >
              <IconPlus />
            </button>
            <button
              type="button"
              aria-label={t("imageCrop.zoomOut")}
              class="flex size-10 cursor-pointer items-center justify-center rounded-[10px] bg-black/60 text-lg backdrop-blur-sm transition-[scale,background-color,opacity] hover:bg-black/70 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => handleZoomButtonClick("out")}
              disabled={crop.scale() <= crop.minScale()}
            >
              <IconMinus />
            </button>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <Button onClick={props.onCancel}>{t("common.cancel")}</Button>
        <Button intent="gradient" onClick={exportCroppedImage}>
          {t("imageCrop.confirm")}
        </Button>
      </div>
    </div>
  );
}
