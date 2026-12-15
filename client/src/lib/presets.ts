import type { Codec, QualitySettings } from "./api";
import { t } from "./i18n";

export type PresetId = "office" | "cinema" | "gaming" | "saver";

export interface Preset {
  id: PresetId;
  settings: Omit<QualitySettings, "codec">;
}

/** Neara v2 M3 场景化预设：极清办公 / 影视流畅 / 游戏跟手（+ 省流兜底）。名称与说明见 i18n.ts 的 preset.* */
export const PRESETS: Preset[] = [
  { id: "office", settings: { fps: 60, bitrateKbps: 40000, maxShort: 0, adaptive: true } },
  { id: "cinema", settings: { fps: 60, bitrateKbps: 30000, maxShort: 1080, adaptive: true } },
  { id: "gaming", settings: { fps: 120, bitrateKbps: 80000, maxShort: 1080, adaptive: true } },
  { id: "saver", settings: { fps: 30, bitrateKbps: 3000, maxShort: 720, adaptive: true } },
];

export const DEFAULT_PRESET: PresetId = "cinema";

export const presetName = (id: PresetId) => t(`preset.${id}`);
export const presetDesc = (id: PresetId) => t(`preset.${id}.desc`);
export const codecHint = (c: Codec) => t(`codec.hint.${c}`);

export function presetSettings(id: PresetId, codec: Codec): QualitySettings {
  const p = PRESETS.find((p) => p.id === id) ?? PRESETS[1];
  return { ...p.settings, codec };
}

/** 判断当前设置是否与某个预设一致 */
export function matchPreset(s: QualitySettings): PresetId | null {
  const p = PRESETS.find(
    (p) =>
      p.settings.fps === s.fps &&
      p.settings.bitrateKbps === s.bitrateKbps &&
      p.settings.maxShort === s.maxShort,
  );
  return p?.id ?? null;
}

export const CODEC_LABEL: Record<Codec, string> = {
  h264: "H.264",
  h265: "H.265 / HEVC",
  av1: "AV1",
};
