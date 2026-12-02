import { runYtDlp, StreamPlayerError } from './StreamPlayer.js';

export interface PlaylistEntry {
  url: string;
  title: string;
}

interface FlatPlaylist {
  title?: string;
  playlist_count?: number | null;
  entries?: ({ id?: string; title?: string; live_status?: string | null } | null)[];
}

// 清單裡的私人/已刪除影片仍會被列出，只能靠這些佔位標題辨認（yt-dlp 固定用英文介面請求）。
const UNAVAILABLE_TITLES = new Set(['[Private video]', '[Deleted video]']);

/**
 * 只列出清單內容（--flat-playlist），不逐首解析，所以整份清單只需要一次 yt-dlp 呼叫。
 * 只讀前 limit 筆，並略過私人/已刪除影片與直播。
 */
export async function fetchPlaylist(
  url: string,
  limit: number,
): Promise<{ title: string; entries: PlaylistEntry[]; truncated: boolean }> {
  const stdout = await runYtDlp(
    ['--flat-playlist', '--playlist-end', String(limit), '-J', url],
    '無法讀取這份播放清單，可能是私人或已刪除（只支援公開或非公開的清單）',
  );

  let data: FlatPlaylist;
  try {
    data = JSON.parse(stdout) as FlatPlaylist;
  } catch (err) {
    throw new StreamPlayerError('無法解析播放清單，請稍後再試', err);
  }

  const entries: PlaylistEntry[] = [];
  for (const entry of data.entries ?? []) {
    if (!entry?.id || !entry.title || UNAVAILABLE_TITLES.has(entry.title)) continue;
    if (entry.live_status === 'is_live' || entry.live_status === 'is_upcoming') continue;
    entries.push({ url: `https://www.youtube.com/watch?v=${entry.id}`, title: entry.title });
  }
  return { title: data.title ?? '播放清單', entries, truncated: (data.playlist_count ?? 0) > limit };
}
