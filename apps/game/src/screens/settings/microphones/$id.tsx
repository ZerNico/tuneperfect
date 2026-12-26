import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import { affects, createMemo, createStore, Errored, isPending, Loading, refresh, untrack } from "solid-js";
import IconLoaderCircle from "~icons/ph/spinner-gap-bold";

import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import MicLevelMeter from "~/components/mic-level-meter";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { native } from "~/lib/native/client";
import type { Microphone as Device } from "~/lib/native/types.gen";
import { report } from "~/lib/report";
import { notify } from "~/lib/toast";
import { getColorVar, MIC_COLORS } from "~/lib/utils/color";
import { type Microphone, settingsStore } from "~/stores/settings";

const route = getRouteApi("/settings/microphones/$id");

type WiredMicrophone = Extract<Microphone, { kind: "wired" }>;
/** A microphone being edited: a new one has no device until one is chosen (the first one is shown meanwhile). */
type Draft = Omit<WiredMicrophone, "name"> & { name: string | null };

export default function MicrophoneScreen() {
  const navigate = useNavigate();
  const onBack = () => {
    void navigate({ to: "/settings/microphones" });
  };

  const params = route.useParams();
  const id = () => {
    const id = Number.parseInt(params().id, 10);
    return Number.isNaN(id) ? -1 : id;
  };

  const devices = createMemo(() =>
    native.microphones.list().catch((error: unknown) => {
      console.error("Failed to list microphones:", error);
      report("microphones.open", error);
      throw error;
    }),
  );
  // Reads as pending while it runs, so the reload item can show it.
  const reloadDevices = () => {
    affects(devices);
    void refresh(devices);
  };

  return (
    <Layout
      intent="secondary"
      header={
        <TitleBar title={t("settings.title")} description={t("settings.sections.microphones.title")} onBack={onBack} />
      }
      footer={<SettingsFooter />}
    >
      <Errored
        fallback={(_error, reset) => (
          <DevicesFailed
            onBack={onBack}
            onRetry={() => {
              reloadDevices();
              reset();
            }}
          />
        )}
      >
        <Loading
          fallback={
            <div class="flex grow items-center justify-center">
              <IconLoaderCircle class="animate-spin text-6xl" />
            </div>
          }
        >
          <MicrophoneEditor
            index={id()}
            devices={devices()}
            reloading={isPending(() => devices())}
            onReload={reloadDevices}
            onBack={onBack}
          />
        </Loading>
      </Errored>
    </Layout>
  );
}

/** The slot's saved microphone, or a new one. */
function initialDraft(index: number): Draft {
  const slot = settingsStore.microphones()[index];
  if (slot?.kind === "wired") return { ...slot };
  return {
    kind: "wired",
    name: null,
    channel: 0,
    color: settingsStore.freeMicColor(index),
    delay: 200,
    gain: 1,
    threshold: 2,
  };
}

interface MicrophoneEditorProps {
  index: number;
  devices: Device[];
  reloading: boolean;
  onReload: () => void;
  onBack: () => void;
}

function MicrophoneEditor(props: MicrophoneEditorProps) {
  // Taken from the settings once per slot: reloading the devices (or saving elsewhere) never overwrites edits.
  const [draft, setDraft] = createStore<Draft>(() => {
    const index = props.index;
    return untrack(() => initialDraft(index));
  });
  const existing = () => settingsStore.microphones()[props.index]?.kind === "wired";

  // Devices by id (names can repeat, e.g. two of the same USB mic); devices without an id
  // fall back to their name.
  const deviceKey = (device: Device) => device.id ?? `name:${device.name}`;
  const deviceByKey = (key: string) => props.devices.find((device) => deviceKey(device) === key);
  const deviceLabel = (key: string) => {
    const device = deviceByKey(key);
    if (!device) return draft.name ?? "?";
    const twins = props.devices.filter((other) => other.name === device.name);
    return twins.length > 1 ? `${device.name} (${twins.indexOf(device) + 1})` : device.name;
  };
  /** The draft's device among the connected ones; a new microphone shows the first one. */
  const selectedDevice = () => {
    if (draft.deviceId) return deviceByKey(draft.deviceId);
    if (draft.name !== null) return props.devices.find((device) => device.name === draft.name);
    return props.devices[0];
  };

  /**
   * The draft's channel on the device it shows: after a refresh that may be another device with fewer channels.
   * Unknown devices (disconnected) keep it.
   */
  const channel = () => {
    const device = selectedDevice();
    const wanted = draft.channel;
    return device ? Math.min(wanted, Math.max(device.channels, 1) - 1) : wanted;
  };

  /**
   * The draft as saved: a new microphone takes the device it shows, and configs saved before device ids existed get
   * the id of the device with their name, so saving without changing the mic still stores it.
   */
  const toMicrophone = (): WiredMicrophone | null => {
    const device = selectedDevice();
    const name = draft.name ?? device?.name ?? null;
    if (name === null) return null;
    return { ...draft, name, channel: channel(), deviceId: draft.deviceId ?? device?.id ?? undefined };
  };

  const deleteMicrophone = () => {
    settingsStore.deleteMicrophone(props.index);
    props.onBack();
  };

  const saveMicrophone = () => {
    const mic = toMicrophone();
    if (!mic) {
      notify({ message: t("settings.sections.microphones.noDevice"), intent: "error" });
      return;
    }
    settingsStore.saveMicrophone(props.index, mic);
    props.onBack();
  };

  const menuItems = createMemo((): MenuItem[] => [
    select({
      label: t("settings.sections.microphones.microphone"),
      value: () => {
        const device = selectedDevice();
        return device ? deviceKey(device) : null;
      },
      onChange: (key: string) => {
        const device = deviceByKey(key);
        if (!device) return;
        // Persist the stable device id alongside the name so the mic can
        // still be matched if its name changes or collides.
        setDraft((mic) => {
          mic.name = device.name;
          mic.deviceId = device.id ?? undefined;
          mic.channel = Math.min(mic.channel, Math.max(device.channels, 1) - 1);
        });
      },
      options: () => props.devices.map(deviceKey),
      renderValue: (key: string | null) => <span>{key !== null ? deviceLabel(key) : "?"}</span>,
    }),
    {
      type: "button",
      label: (
        <span class="flex items-center gap-3">
          {t("settings.sections.microphones.reloadDevices")}
          {props.reloading && <IconLoaderCircle class="animate-spin" />}
        </span>
      ),
      action: () => props.onReload(),
    },
    select({
      label: t("settings.sections.microphones.channel"),
      value: channel,
      onChange: (channel: number) => {
        setDraft((mic) => {
          mic.channel = channel;
        });
      },
      renderValue: (channel: number | null) => <span>{channel !== null ? `${channel + 1}` : "?"}</span>,
      // The device's own inputs; 8 when it's unknown (e.g. the saved device is unplugged).
      options: () => Array.from({ length: selectedDevice()?.channels || 8 }, (_, channel) => channel),
    }),
    select({
      label: t("settings.sections.microphones.color"),
      value: () => draft.color,
      onChange: (color: string) => {
        setDraft((mic) => {
          mic.color = color;
        });
      },
      options: [...MIC_COLORS],
      renderValue: (color: string | null) => (
        <div
          class="h-8 w-8 rounded-full border-[0.2cqw] border-white"
          style={{ background: color ? getColorVar(color, 500) : "transparent" }}
        />
      ),
    }),
    {
      type: "slider",
      label: t("settings.sections.microphones.delay"),
      value: () => draft.delay,
      min: 0,
      max: 500,
      step: 10,
      onInput: (delay: number) => {
        setDraft((mic) => {
          mic.delay = delay;
        });
      },
    },
    {
      type: "slider",
      label: t("settings.sections.microphones.gain"),
      value: () => draft.gain,
      min: 0,
      max: 3,
      step: 0.1,
      onInput: (gain: number) => {
        setDraft((mic) => {
          mic.gain = gain;
        });
      },
    },
    {
      type: "slider",
      label: t("settings.sections.microphones.threshold"),
      value: () => draft.threshold,
      min: 0,
      max: 5,
      step: 0.1,
      onInput: (threshold: number) => {
        setDraft((mic) => {
          mic.threshold = threshold;
        });
      },
    },
    {
      type: "custom",
      interactive: false,
      render: () => (
        <MicLevelMeter
          deviceId={() => toMicrophone()?.deviceId}
          name={() => toMicrophone()?.name ?? null}
          channel={channel}
          gain={() => draft.gain}
          threshold={() => draft.threshold}
        />
      ),
    },
    // A new microphone isn't saved yet, so there's nothing to delete.
    ...(existing()
      ? [
          {
            type: "button",
            label: t("settings.delete"),
            action: deleteMicrophone,
          } satisfies MenuItem,
        ]
      : []),
    {
      type: "button",
      label: t("settings.save"),
      action: saveMicrophone,
    },
  ]);

  return <Menu items={menuItems()} onBack={props.onBack} />;
}

/** The devices couldn't be listed: try again, or go back. */
function DevicesFailed(props: { onRetry: () => void; onBack: () => void }) {
  return (
    <div class="flex grow flex-col items-center justify-center gap-6">
      <p class="text-2xl text-white/70">{t("settings.sections.microphones.devicesFailed")}</p>
      <Menu
        class="h-auto! w-[30cqw] grow-0"
        items={[{ type: "button", label: t("settings.sections.microphones.retry"), action: props.onRetry }]}
        onBack={props.onBack}
      />
    </div>
  );
}
