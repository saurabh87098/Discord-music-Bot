/**
 * Phoenix — Database Seed Script
 *
 * Seeds the database with development data.
 * Run: npm run db:seed
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding Phoenix database...\n');

  // Seed a test guild
  const guild = await prisma.guild.upsert({
    where: { discordId: '000000000000000001' },
    update: {},
    create: {
      discordId: '000000000000000001',
      name: 'Phoenix Dev Server',
      ownerId: '000000000000000099',
      locale: 'en-US',
      settings: {
        maxQueueSize: 100,
        defaultVolume: 80,
        announceNowPlaying: true,
        autoDisconnect: true,
        autoDisconnectTimeout: 5,
        djRoleIds: [],
        djChannelId: null,
      },
    },
  });

  console.log(`✅ Guild seeded: ${guild.name} (${guild.discordId})`);

  // Seed a test user
  const user = await prisma.user.upsert({
    where: { discordId: '000000000000000099' },
    update: {},
    create: {
      discordId: '000000000000000099',
      username: 'dev_user',
      displayName: 'Dev User',
      preferences: {
        audioQuality: 'high',
        dmNotifications: false,
      },
    },
  });

  console.log(`✅ User seeded: ${user.username} (${user.discordId})`);

  console.log('\n🎉 Seed complete!');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
