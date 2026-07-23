/**
 * User domain entity.
 *
 * Pure TypeScript type with no Prisma dependency.
 */
export interface UserEntity {
  id: string;
  discordId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  isBlacklisted: boolean;
  blacklistReason: string | null;
  preferences: UserPreferences;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Per-user preferences.
 */
export interface UserPreferences {
  /** Preferred audio quality */
  audioQuality?: 'low' | 'medium' | 'high';
  /** Whether to receive DM notifications */
  dmNotifications?: boolean;
}

/**
 * Default user preferences applied on first interaction.
 */
export const DEFAULT_USER_PREFERENCES: Required<UserPreferences> = {
  audioQuality: 'high',
  dmNotifications: false,
};
