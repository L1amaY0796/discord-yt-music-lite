import { MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { fetchPlaylist } from '../player/playlist.js';
import { MAX_QUEUE_SIZE } from '../player/QueueManager.js';
import type { SessionManager } from '../player/SessionManager.js';
import { StreamPlayerError } from '../player/StreamPlayer.js';
import { parsePlaylistUrl } from '../player/youtubeUrl.js';

const INVALID_URL_MESSAGES = {
  invalid: '請提供有效的 YouTube 播放清單網址',
  'not-youtube': '只支援 YouTube 網址',
  'not-a-playlist': '這個網址沒有播放清單（單曲請用 /play）',
  mix: '不支援 YouTube 合輯（Mix）',
  private: '不支援私人清單（稍後觀看、喜歡的影片），只支援公開或非公開的清單',
} as const;

export const data = new SlashCommandBuilder()
  .setName('playlist')
  .setDescription('把 YouTube 播放清單加入佇列（公開或非公開，不支援合輯）')
  .addStringOption((option) =>
    option.setName('url').setDescription('YouTube 播放清單網址').setRequired(true),
  );

export async function execute(interaction: ChatInputCommandInteraction, sessions: SessionManager): Promise<void> {
  if (!interaction.inCachedGuild()) {
    await interaction.reply({ content: '這個指令只能在伺服器頻道中使用', flags: MessageFlags.Ephemeral });
    return;
  }

  const { guildId, channel } = interaction;
  const voiceChannel = interaction.member.voice.channel;
  if (!voiceChannel) {
    await interaction.reply({ content: '請先加入一個語音頻道', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!channel) {
    await interaction.reply({ content: '無法在此頻道使用', flags: MessageFlags.Ephemeral });
    return;
  }

  const parsed = parsePlaylistUrl(interaction.options.getString('url', true));
  if (!parsed.ok) {
    await interaction.reply({ content: INVALID_URL_MESSAGES[parsed.reason], flags: MessageFlags.Ephemeral });
    return;
  }

  const fullMessage = `播放佇列已滿（上限 ${MAX_QUEUE_SIZE} 首），請稍後再試`;
  if (sessions.queueSize(guildId) >= MAX_QUEUE_SIZE) {
    await interaction.reply({ content: fullMessage, flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferReply();

  // 先讀清單再加入語音：清單無效時不必進頻道。
  let playlist: Awaited<ReturnType<typeof fetchPlaylist>>;
  try {
    playlist = await fetchPlaylist(parsed.url, MAX_QUEUE_SIZE);
  } catch (err) {
    console.error('[playlist]', err);
    await interaction.editReply(err instanceof StreamPlayerError ? err.message : '讀取播放清單失敗，請稍後再試');
    return;
  }
  if (playlist.entries.length === 0) {
    await interaction.editReply('這份播放清單沒有可播放的影片');
    return;
  }

  try {
    await sessions.join(guildId, voiceChannel, channel);
  } catch {
    await interaction.editReply('無法加入語音頻道，請稍後再試');
    return;
  }

  // 上限由 enqueue() 逐首把關；讀清單期間別人也可能加歌，不能用事先算好的剩餘空位。
  let added = 0;
  for (const { url, title } of playlist.entries) {
    if (!sessions.enqueue(guildId, { query: url, requestedBy: interaction.user.id, title }).queued) break;
    added++;
  }

  if (added === 0) {
    await interaction.editReply(fullMessage);
    return;
  }
  let note = '';
  if (added < playlist.entries.length) {
    note = `，佇列已滿（上限 ${MAX_QUEUE_SIZE} 首），其餘未加入`;
  } else if (playlist.truncated) {
    note = `（只讀取清單前 ${MAX_QUEUE_SIZE} 首）`;
  }
  await interaction.editReply(`已從「${playlist.title}」加入 ${added} 首${note}`);
}
