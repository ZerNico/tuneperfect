import type { JSX } from "@solidjs/web";
import { createSignal, onSettled } from "solid-js";
import IconAppleLogo from "~icons/ph/apple-logo-fill";
import IconLinuxLogo from "~icons/ph/linux-logo-fill";
import IconWindowsLogo from "~icons/ph/windows-logo-fill";

export type PlatformId = "macos" | "windows" | "linux";

export interface Platform {
  id: PlatformId;
  name: string;
  detail: string;
  icon: (props: { class?: string }) => JSX.Element;
}

export const PLATFORMS: Platform[] = [
  { id: "macos", name: "macOS", detail: "Apple Silicon & Intel · macOS 13+", icon: IconAppleLogo },
  { id: "windows", name: "Windows", detail: "x64 & ARM64 · Windows 10+", icon: IconWindowsLogo },
  { id: "linux", name: "Linux", detail: "AppImage, .deb & .rpm", icon: IconLinuxLogo },
];

function detect(): PlatformId | "mobile" | undefined {
  const agent = navigator.userAgent;
  // iPadOS can request desktop sites with a Macintosh user agent.
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) {
    return "mobile";
  }
  if (/Windows NT/.test(agent)) return "windows";
  if (/Macintosh/.test(agent)) return "macos";
  if (/Linux/.test(agent)) return "linux";
}

export function usePlatform() {
  const [id, setId] = createSignal<ReturnType<typeof detect>>();
  onSettled(() => {
    setId(detect());
  });
  return {
    mobile: () => id() === "mobile",
    desktop: () => PLATFORMS.find((platform) => platform.id === id()),
  };
}
