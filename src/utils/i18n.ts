export const translations: Record<string, Record<string, string>> = {
  en: {
    'error.voice_channel_required': 'You must be in a voice channel to use this command.',
    'error.guild_only': 'This command can only be used in a Discord server.',
    'now_playing.title': 'Now Playing',
    'now_playing.requester': 'Requester',
    'queue.empty': 'The queue is empty.',
    'settings.updated': 'Settings updated successfully.',
  },
  es: {
    'error.voice_channel_required': 'Debes estar en un canal de voz para usar este comando.',
    'error.guild_only': 'Este comando solo se puede usar en un servidor.',
    'now_playing.title': 'Reproduciendo Ahora',
    'now_playing.requester': 'Solicitante',
    'queue.empty': 'La cola está vacía.',
    'settings.updated': 'Configuración actualizada con éxito.',
  },
  fr: {
    'error.voice_channel_required':
      'Vous devez être dans un salon vocal pour utiliser cette commande.',
    'error.guild_only': 'Cette commande ne peut être utilisée que sur un serveur.',
    'now_playing.title': 'En Cours de Lecture',
    'now_playing.requester': 'Demandeur',
    'queue.empty': "La file d'attente est vide.",
    'settings.updated': 'Paramètres mis à jour avec succès.',
  },
  de: {
    'error.voice_channel_required':
      'Du musst in einem Sprachkanal sein, um diesen Befehl zu nutzen.',
    'error.guild_only': 'Dieser Befehl kann nur in einem Server verwendet werden.',
    'now_playing.title': 'Jetzt läuft',
    'now_playing.requester': 'Auftraggeber',
    'queue.empty': 'Die Warteschlange ist leer.',
    'settings.updated': 'Einstellungen erfolgreich aktualisiert.',
  },
  hi: {
    'error.voice_channel_required':
      'इस कमांड का उपयोग करने के लिए आपको एक वॉयस चैनल में होना चाहिए।',
    'error.guild_only': 'यह कमांड केवल एक सर्वर में इस्तेमाल किया जा सकता है।',
    'now_playing.title': 'अभी बज रहा है',
    'now_playing.requester': 'निवेदक',
    'queue.empty': 'कतार खाली है।',
    'settings.updated': 'सेटिंग्स सफलतापूर्वक अपडेट की गईं।',
  },
  ja: {
    'error.voice_channel_required':
      'このコマンドを使用するには、ボイスチャンネルに入っている必要があります。',
    'error.guild_only': 'このコマンドはサーバー内でのみ使用できます。',
    'now_playing.title': '再生中',
    'now_playing.requester': 'リクエスター',
    'queue.empty': 'キューは空です。',
    'settings.updated': '設定が更新されました。',
  },
};

/**
 * Translate helper function
 */
export function t(key: string, lang = 'en', variables?: Record<string, string>): string {
  const dictionary = translations[lang] || translations.en!;
  let text = dictionary[key] || translations.en![key] || key;
  if (variables) {
    Object.entries(variables).forEach(([k, v]) => {
      text = text.replace(new RegExp(`{${k}}`, 'g'), v);
    });
  }
  return text;
}
