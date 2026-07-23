import { jest } from '@jest/globals';
import { EQ_PRESETS, CustomFilterManager } from '../src/music/FilterManager';

describe('CustomFilterManager', () => {
  it('should define valid EQ presets bands values', () => {
    expect(EQ_PRESETS.flat).toBeDefined();
    expect(EQ_PRESETS.bassboost).toBeDefined();
    expect(EQ_PRESETS.rock).toBeDefined();

    // Verify bassboost band indexes
    expect(EQ_PRESETS.bassboost[0]?.band).toBe(0);
    expect(EQ_PRESETS.bassboost[0]?.gain).toBe(0.25);
  });

  it('should apply filters to player successfully', async () => {
    const mockPlayer: any = {
      filterManager: {
        data: {},
        applyPlayerFilters: jest.fn().mockResolvedValue(undefined),
        setEQ: jest.fn().mockResolvedValue(undefined),
      },
    };

    const manager = new CustomFilterManager(mockPlayer);

    // Test Tremolo toggle
    await manager.toggleTremolo(true, 12, 0.6);
    expect(mockPlayer.filterManager.data.tremolo).toEqual({ frequency: 12, depth: 0.6 });
    expect(mockPlayer.filterManager.applyPlayerFilters).toHaveBeenCalled();

    // Test Tremolo disable
    await manager.toggleTremolo(false);
    expect(mockPlayer.filterManager.data.tremolo).toBeUndefined();
  });
});
