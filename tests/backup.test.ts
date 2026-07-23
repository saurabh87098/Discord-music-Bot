import { jest } from '@jest/globals';
import fs from 'fs';
import zlib from 'zlib';
import { BackupSystem } from '../src/utils/backup';

describe('BackupSystem', () => {
  let existsSpy: any;
  let readSpy: any;
  let unzipSpy: any;

  afterEach(() => {
    if (existsSpy) existsSpy.mockRestore();
    if (readSpy) readSpy.mockRestore();
    if (unzipSpy) unzipSpy.mockRestore();
  });

  it('should verify correct backup file structure', () => {
    const mockBackupPayload = {
      version: '1.0.0',
      data: {
        guildSettings: [],
        playlists: [],
        favorites: [],
      },
    };

    existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    readSpy = jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('compressed-data'));
    unzipSpy = jest
      .spyOn(zlib, 'gunzipSync')
      .mockReturnValue(Buffer.from(JSON.stringify(mockBackupPayload)));

    const isValid = BackupSystem.verifyBackup('backup-test.json.gz');
    expect(isValid).toBe(true);
  });

  it('should return false if backup file does not exist', () => {
    existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(false);

    const isValid = BackupSystem.verifyBackup('non-existent.json.gz');
    expect(isValid).toBe(false);
  });
});
