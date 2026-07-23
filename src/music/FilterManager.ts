import type { Player } from 'lavalink-client';

export const EQ_PRESETS = {
  flat: Array(15)
    .fill(0)
    .map((_, i) => ({ band: i, gain: 0.0 })),
  bassboost: [
    { band: 0, gain: 0.25 },
    { band: 1, gain: 0.2 },
    { band: 2, gain: 0.15 },
    { band: 3, gain: 0.1 },
    { band: 4, gain: 0.05 },
  ],
  vocalboost: [
    { band: 4, gain: 0.08 },
    { band: 5, gain: 0.12 },
    { band: 6, gain: 0.15 },
    { band: 7, gain: 0.12 },
    { band: 8, gain: 0.08 },
  ],
  rock: [
    { band: 0, gain: 0.15 },
    { band: 1, gain: 0.12 },
    { band: 2, gain: 0.08 },
    { band: 3, gain: -0.02 },
    { band: 4, gain: -0.05 },
    { band: 5, gain: -0.02 },
    { band: 6, gain: 0.04 },
    { band: 7, gain: 0.08 },
    { band: 8, gain: 0.1 },
    { band: 9, gain: 0.12 },
  ],
  pop: [
    { band: 0, gain: -0.02 },
    { band: 1, gain: -0.01 },
    { band: 2, gain: 0.08 },
    { band: 3, gain: 0.12 },
    { band: 4, gain: 0.15 },
    { band: 5, gain: 0.12 },
    { band: 6, gain: 0.02 },
    { band: 7, gain: -0.02 },
    { band: 8, gain: -0.05 },
    { band: 9, gain: -0.05 },
  ],
  classical: [
    { band: 0, gain: 0.15 },
    { band: 1, gain: 0.12 },
    { band: 2, gain: 0.08 },
    { band: 3, gain: 0.05 },
    { band: 4, gain: -0.02 },
    { band: 5, gain: -0.05 },
    { band: 6, gain: -0.05 },
    { band: 7, gain: 0.02 },
    { band: 8, gain: 0.08 },
    { band: 9, gain: 0.12 },
  ],
  edm: [
    { band: 0, gain: 0.12 },
    { band: 1, gain: 0.08 },
    { band: 2, gain: 0.0 },
    { band: 3, gain: -0.05 },
    { band: 4, gain: 0.05 },
    { band: 5, gain: 0.1 },
    { band: 6, gain: 0.12 },
    { band: 7, gain: 0.08 },
    { band: 8, gain: 0.04 },
    { band: 9, gain: 0.02 },
  ],
  jazz: [
    { band: 0, gain: 0.08 },
    { band: 1, gain: 0.04 },
    { band: 2, gain: 0.02 },
    { band: 3, gain: 0.05 },
    { band: 4, gain: -0.02 },
    { band: 5, gain: -0.05 },
    { band: 6, gain: 0.0 },
    { band: 7, gain: 0.04 },
    { band: 8, gain: 0.08 },
    { band: 9, gain: 0.12 },
  ],
  metal: [
    { band: 0, gain: 0.08 },
    { band: 1, gain: 0.06 },
    { band: 2, gain: 0.04 },
    { band: 3, gain: 0.02 },
    { band: 4, gain: -0.02 },
    { band: 5, gain: -0.04 },
    { band: 6, gain: -0.02 },
    { band: 7, gain: 0.04 },
    { band: 8, gain: 0.06 },
    { band: 9, gain: 0.08 },
  ],
  acoustic: [
    { band: 0, gain: 0.05 },
    { band: 1, gain: 0.03 },
    { band: 2, gain: 0.02 },
    { band: 3, gain: 0.05 },
    { band: 4, gain: 0.08 },
    { band: 5, gain: 0.05 },
    { band: 6, gain: 0.03 },
    { band: 7, gain: 0.05 },
    { band: 8, gain: 0.08 },
    { band: 9, gain: 0.05 },
  ],
  piano: [
    { band: 0, gain: 0.08 },
    { band: 1, gain: 0.05 },
    { band: 2, gain: 0.03 },
    { band: 3, gain: -0.02 },
    { band: 4, gain: -0.05 },
    { band: 5, gain: -0.02 },
    { band: 6, gain: 0.03 },
    { band: 7, gain: 0.05 },
    { band: 8, gain: 0.08 },
    { band: 9, gain: 0.05 },
  ],
  podcast: [
    { band: 0, gain: -0.05 },
    { band: 1, gain: -0.02 },
    { band: 2, gain: 0.02 },
    { band: 3, gain: 0.05 },
    { band: 4, gain: 0.08 },
    { band: 5, gain: 0.08 },
    { band: 6, gain: 0.05 },
    { band: 7, gain: 0.02 },
    { band: 8, gain: -0.02 },
    { band: 9, gain: -0.05 },
  ],
};

/**
 * CustomFilterManager — adds multi-filter blending configurations
 * to standard Lavalink streams.
 */
export class CustomFilterManager {
  constructor(private readonly player: Player) {}

  /** Clear all active filter data */
  async resetAll(): Promise<void> {
    await this.player.filterManager.resetFilters();
  }

  /** Apply equalizer preset */
  async applyEQPreset(preset: keyof typeof EQ_PRESETS): Promise<void> {
    const bands = EQ_PRESETS[preset];
    if (bands) {
      await this.player.filterManager.setEQ(bands);
    }
  }

  /** Apply custom EQ bands */
  async applyCustomEQ(bands: { band: number; gain: number }[]): Promise<void> {
    await this.player.filterManager.setEQ(bands);
  }

  /** Toggle Tremolo */
  async toggleTremolo(enable: boolean, frequency = 10, depth = 0.5): Promise<void> {
    if (enable) {
      this.player.filterManager.data.tremolo = { frequency, depth };
    } else {
      delete this.player.filterManager.data.tremolo;
    }
    await this.player.filterManager.applyPlayerFilters();
  }

  /** Toggle Vibrato */
  async toggleVibrato(enable: boolean, frequency = 2, depth = 0.5): Promise<void> {
    if (enable) {
      this.player.filterManager.data.vibrato = { frequency, depth };
    } else {
      delete this.player.filterManager.data.vibrato;
    }
    await this.player.filterManager.applyPlayerFilters();
  }

  /** Toggle Rotation (3D Audio) */
  async toggleRotation(enable: boolean, rotationHz = 0.2): Promise<void> {
    if (enable) {
      this.player.filterManager.data.rotation = { rotationHz };
    } else {
      delete this.player.filterManager.data.rotation;
    }
    await this.player.filterManager.applyPlayerFilters();
  }

  /** Toggle Distortion */
  async toggleDistortion(enable: boolean): Promise<void> {
    if (enable) {
      this.player.filterManager.data.distortion = {
        sinOffset: 0.0,
        sinScale: 1.0,
        cosOffset: 0.0,
        cosScale: 1.0,
        tanOffset: 0.0,
        tanScale: 1.0,
        offset: 0.0,
        scale: 1.0,
      };
    } else {
      delete this.player.filterManager.data.distortion;
    }
    await this.player.filterManager.applyPlayerFilters();
  }

  /** Toggle Karaoke */
  async toggleKaraoke(
    enable: boolean,
    level = 1.0,
    monoLevel = 1.0,
    filterBand = 220.0,
    filterWidth = 100.0,
  ): Promise<void> {
    if (enable) {
      this.player.filterManager.data.karaoke = { level, monoLevel, filterBand, filterWidth };
    } else {
      delete this.player.filterManager.data.karaoke;
    }
    await this.player.filterManager.applyPlayerFilters();
  }

  /** Toggle Low Pass */
  async toggleLowPass(enable: boolean, smoothing = 20.0): Promise<void> {
    if (enable) {
      this.player.filterManager.data.lowPass = { smoothing };
    } else {
      delete this.player.filterManager.data.lowPass;
    }
    await this.player.filterManager.applyPlayerFilters();
  }

  /** Toggle High Pass */
  async toggleHighPass(enable: boolean, smoothing = 20.0): Promise<void> {
    if (enable) {
      this.player.filterManager.data.highPass = { smoothing };
    } else {
      delete this.player.filterManager.data.highPass;
    }
    await this.player.filterManager.applyPlayerFilters();
  }
}
