import { type Accessor, createEffect, createMemo, createSignal } from "solid-js";

export function createDecodedImage(url: Accessor<string>) {
  return createMemo(async () => {
    const img = new Image();
    img.src = url();
    await img.decode();
    return img;
  });
}

/** One square crop in canvas coordinates. Each app owns its inputs and output encoding. */
export function createCrop(
  image: Accessor<HTMLImageElement>,
  size: Accessor<number>,
  canvas: () => HTMLCanvasElement | undefined,
) {
  const minScale = createMemo(() => Math.max(size() / image().naturalWidth, size() / image().naturalHeight));
  const [crop, setCrop] = createSignal(() => {
    const scale = minScale();
    return {
      scale,
      x: (size() - image().naturalWidth * scale) / 2,
      y: (size() - image().naturalHeight * scale) / 2,
    };
  });
  const constrain = (scale: number, x: number, y: number) => ({
    scale,
    x: Math.max(size() - image().naturalWidth * scale, Math.min(0, x)),
    y: Math.max(size() - image().naturalHeight * scale, Math.min(0, y)),
  });
  const pan = (dx: number, dy: number) => setCrop(({ scale, x, y }) => constrain(scale, x + dx, y + dy));
  const zoom = (factor: number, cx = size() / 2, cy = size() / 2) => {
    setCrop((prev) => {
      const scale = Math.max(minScale(), Math.min(5, prev.scale * factor));
      // Keep the image point below the cursor (or the centre) fixed until an edge is reached.
      const ratio = scale / prev.scale;
      return constrain(scale, cx - (cx - prev.x) * ratio, cy - (cy - prev.y) * ratio);
    });
  };

  createEffect(
    () => ({ img: image(), crop: crop(), size: size() }),
    ({ img, crop: { scale, x, y }, size }) => {
      const ctx = canvas()?.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, x, y, img.naturalWidth * scale, img.naturalHeight * scale);
    },
  );
  const exportCanvas = (resolution: number) => {
    const output = document.createElement("canvas");
    output.width = output.height = resolution;
    const ctx = output.getContext("2d");
    if (!ctx) return;
    const { x, y, scale } = crop();
    const width = size() / scale;
    ctx.drawImage(image(), -x / scale, -y / scale, width, width, 0, 0, resolution, resolution);
    return output;
  };
  return { pan, zoom, exportCanvas, minScale, scale: createMemo(() => crop().scale) };
}
