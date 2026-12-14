import { useNavigate } from "@tanstack/solid-router";
import { onSettled } from "solid-js";

import { roundStore } from "~/stores/round";

export default function NextScreen() {
  const navigate = useNavigate();

  // Advances the medley queue by removing the first song, once (not while the screen is set up).
  onSettled(() => {
    roundStore.setSettings((prev) => {
      if (!prev) return undefined;
      return {
        ...prev,
        songs: prev.songs.slice(1),
      };
    });
    void navigate({ to: "/game/restart", replace: true });
  });

  return null;
}
