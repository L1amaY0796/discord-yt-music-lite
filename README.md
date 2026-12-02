# dc-ytmusic-lite

自己架來用的 Discord 音樂機器人，跑在 Raspberry Pi 5（k3s）上。

貼 YouTube 網址就播，不能用關鍵字搜尋。音訊由 yt-dlp 抓下來，直接 pipe 給 ffmpeg 轉檔，不存檔。佇列放在記憶體裡，上限 50 首，重啟就沒了。播完或頻道沒人 5 分鐘後會自己離開。

TypeScript、Node.js 22、discord.js v14。

## 指令

| 指令 | 說明 |
|---|---|
| `/play <網址>` | 播放，已經有歌在播就排進佇列 |
| `/playlist <網址>` | 匯入清單前 50 首，佇列滿了就停。公開和非公開清單都可以，不支援合輯（Mix） |
| `/skip` | 跳過這首 |
| `/pause` | 暫停，再打一次繼續 |
| `/queue` | 看正在播的歌和接下來 10 首 |
| `/removelast` | 移除最後加入的那首 |
| `/clear` | 清空待播，不影響正在播的歌 |
| `/stop` | 停止播放、清空佇列並離開 |
| `/log [行數]` | 看最近的 log，預設 20 行，最多 50 行。只有伺服器管理員能用，回覆也只有自己看得到 |

暫停和跳過也可以直接按播放訊息上的按鈕。

## 本機開發

需要 Node.js 22 以上，`ffmpeg` 和 `yt-dlp` 要在 PATH 裡。

```bash
cp .env.example .env
# 填入 DISCORD_TOKEN、DISCORD_CLIENT_ID
# 開發階段可以填 DISCORD_GUILD_ID，指令變更會即時生效
npm install
npm run dev
```

### 建立 Discord Bot

1. 到 [Discord Developer Portal](https://discord.com/developers/applications) 建立 Application
2. Bot 分頁的 Token 填到 `DISCORD_TOKEN`，General Information 的 Application ID 填到 `DISCORD_CLIENT_ID`
3. 不需要開任何 Privileged Gateway Intent
4. 到 OAuth2 的 URL Generator 勾選：
   - Scopes：`bot`、`applications.commands`
   - Bot Permissions：`View Channel`、`Send Messages`、`Connect`、`Speak`
5. 用產生的連結把 bot 加進伺服器

## 部署（k3s / Raspberry Pi 5）

這是我自己的設定，照抄前先改 image 名稱，`k8s/deployment.yaml` 裡也要改。

```bash
docker build -t ghcr.io/l1amay0796/dc-ytmusic-lite:latest .
docker push ghcr.io/l1amay0796/dc-ytmusic-lite:latest

kubectl create secret generic dc-ytmusic-lite-secret \
  --from-literal=DISCORD_TOKEN=xxxxx \
  --from-literal=DISCORD_CLIENT_ID=xxxxx

# image 是私有的才需要
kubectl create secret docker-registry ghcr-pull-secret \
  --docker-server=ghcr.io \
  --docker-username=<GitHub 帳號> \
  --docker-password=<有 read:packages 權限的 token>

kubectl apply -f k8s/deployment.yaml
```

Image 要是 arm64 的，直接在 Pi 上 build 最省事。正式環境不要設 `DISCORD_GUILD_ID`，不然指令只會註冊到那個伺服器。

幾個設定的原因：

- `hostNetwork: true`：Discord 語音走 UDP，走 CNI overlay 容易卡在交握
- `replicas: 1`：佇列在記憶體裡，不能開多份
- 記憶體 512Mi：256Mi 時 yt-dlp 叫起來的 JS runtime 會被 OOM kill

## 已知問題

- 歌曲偶爾會提早結束。修過幾次，還在觀察。
- 偶爾會跳 `Unknown interaction`，通常是網路慢，重打一次就好。
