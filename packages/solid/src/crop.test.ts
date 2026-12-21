import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { createCrop } from "./crop";

const picture = (naturalWidth: number, naturalHeight: number) => ({ naturalWidth, naturalHeight }) as HTMLImageElement;
const surface = () => {
  const context = { drawImage: vi.fn(), clearRect: vi.fn() };
  return { context, canvas: { getContext: () => context } as unknown as HTMLCanvasElement };
};

afterEach(() => vi.unstubAllGlobals());

it("centres the current picture, clamps movement and starts fresh for a different picture", () => {
  const [image, change] = createSignal(picture(800, 400));
  const { canvas, context } = surface();
  const { crop, dispose } = createRoot((dispose) => ({
    crop: createCrop(
      image,
      () => 200,
      () => canvas,
    ),
    dispose,
  }));
  try {
    flush();
    expect(context.drawImage).toHaveBeenLastCalledWith(image(), -100, 0, 400, 200);
    crop.pan(999, -999);
    flush();
    expect(context.drawImage).toHaveBeenLastCalledWith(image(), 0, 0, 400, 200);
    crop.zoom(2, 50, 75);
    flush();
    expect(context.drawImage).toHaveBeenLastCalledWith(image(), -50, -75, 800, 400);
    change(picture(400, 800));
    flush();
    expect(context.drawImage).toHaveBeenLastCalledWith(image(), 0, -100, 200, 400);
    crop.zoom(0.1);
    flush();
    expect(crop.scale()).toBe(crop.minScale());
  } finally {
    dispose();
  }
});

it.each([256, 512])("combines rapid zoom inputs and exports the visible square at %i px", (resolution) => {
  const img = picture(400, 400);
  const { canvas, context } = surface();
  vi.stubGlobal("document", { createElement: () => canvas });
  const { crop, dispose } = createRoot((dispose) => ({
    crop: createCrop(
      () => img,
      () => 400,
      () => undefined,
    ),
    dispose,
  }));
  try {
    flush();
    crop.zoom(2);
    crop.zoom(2);
    flush();
    expect(crop.scale()).toBe(4);
    expect(crop.exportCanvas(resolution)).toMatchObject({ width: resolution, height: resolution });
    expect(context.drawImage).toHaveBeenCalledWith(img, 150, 150, 100, 100, 0, 0, resolution, resolution);
  } finally {
    dispose();
  }
});
