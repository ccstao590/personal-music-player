# Personal Music Player

一个基于 FastAPI + React/Vite 的个人音乐播放器，聚焦“搜索、播放、收藏、管理、推荐”这一条完整链路。项目支持多源歌曲搜索、播放地址解析、歌词获取、收藏与历史记录、标签管理，以及基于个人行为信号的每日推荐。

## 功能亮点

- 多源歌曲搜索与热搜词获取
- 单曲播放地址解析、回退与批量预热
- 歌词拉取与播放器联动
- 收藏、历史记录、搜索历史、标签管理
- 基于历史、收藏和搜索行为生成每日推荐
- 前端使用稳定 `machine_id` 标识设备，按设备隔离个人数据

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 前端 | React 18、TypeScript、Vite、Zustand、Axios、Framer Motion |
| 后端 | FastAPI、Pydantic、HTTPX |
| 数据层 | Supabase |
| 工程化 | ESLint |

## 项目结构

- `frontend/`: React 客户端、播放器 UI 与状态管理
- `backend/`: FastAPI API、音乐源聚合、推荐逻辑、Supabase 访问层

## 系统工作方式

1. 前端通过 `VITE_API_BASE_URL` 调用 FastAPI 后端。
2. 后端负责聚合多音乐源搜索结果，解析播放 URL 与歌词，并将用户数据写入 Supabase。
3. 客户端会生成稳定的 `machine_id`，后端据此创建或查找用户资料，用于隔离收藏、历史、标签和搜索记录。
4. 每日推荐会结合最近播放、收藏歌曲、标签和搜索记录生成个性化候选集。

## 运行要求

- Node.js 20+
- Python 3.11+
- 一个可用的 Supabase 项目
- 可访问的音乐源接口或镜像服务

说明：公开仓库不包含数据库初始化或重置 SQL。请将 schema、迁移和运维脚本维护在你的私有流程中，并确保后端依赖的数据表已经准备完成。

## 快速开始

### 1. 克隆仓库

```bash
git clone https://github.com/ccstao590/personal-music-player.git
cd personal-music-player
```

### 2. 配置后端环境变量

复制 `backend/.env.example` 为 `backend/.env`，填写你自己的配置。

### 3. 配置前端环境变量

复制 `frontend/.env.example` 为 `frontend/.env`。

### 4. 启动后端

```bash
cd backend
pip install -r requirements.txt
python main.py
```

默认监听 `http://localhost:8000`。

### 5. 启动前端

```bash
cd frontend
npm install
npm run dev
```

Vite 默认开发端口通常是 `5173`。如果你希望与后端默认 CORS 示例保持一致，也可以使用：

```bash
npm run dev -- --port 3000
```

## 环境变量

### 后端 `backend/.env`

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `SUPABASE_URL` | 是 | 你的 Supabase 项目地址 |
| `SUPABASE_KEY` | 是 | 可访问项目所需数据表的 Supabase Key |
| `CORS_ORIGINS` | 是 | 允许访问后端的前端来源，使用逗号分隔 |
| `NETEASE_API_MIRRORS` | 否 | 可用的网易云 API 镜像地址列表，使用逗号分隔 |
| `GDMUSIC_API_BASE_URL` | 否 | 你所配置的音乐解析服务地址 |
| `GDMUSIC_SOURCES` | 否 | 启用的音乐源列表，使用逗号分隔 |
| `SECRET_KEY` | 否 | 预留扩展配置，当前项目默认不依赖该值 |

### 前端 `frontend/.env`

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | 否 | 后端 API 基地址，默认可指向 `http://localhost:8000` |

## API 概览

| 能力域 | 代表接口 | 用途 |
| --- | --- | --- |
| 基础检查 | `GET /` | 服务可用性检查 |
| 搜索 | `GET /search`、`GET /search/hot` | 多源搜索与热搜词 |
| 搜索历史 | `GET /search/history/list`、`POST /search/history/add`、`POST /search/history/clear` | 管理搜索历史 |
| 播放解析 | `GET /song/url`、`POST /songs/resolve` | 单曲解析与批量预热 |
| 歌词 | `GET /song/lyric` | 获取歌词内容 |
| 每日推荐 | `GET /recommendations/daily` | 获取或刷新个性化推荐 |
| 历史记录 | `GET /history/list`、`POST /history/add` | 管理播放历史 |
| 收藏 | `GET /favorites/list`、`POST /favorites/add`、`POST /favorites/remove` | 管理收藏歌曲 |
| 标签 | `GET /tags/list`、`POST /tags/create`、`POST /tags/sync` | 管理全局标签与歌曲标签 |

## 开发命令

### 前端构建与检查

```bash
cd frontend
npm install
npm run build
npm run lint
```

## 安全与公开仓库约定

- 不要提交 `backend/.env`、`frontend/.env` 或任何真实凭据
- 不要在前端暴露具有高权限的数据库或服务端密钥
- 数据库初始化、迁移、重置脚本应仅保留在本地或私有仓库中
- 示例配置文件只保留占位值，实际外部服务地址请按你的环境自行填写

## 已知限制

- 歌曲播放能力依赖第三方音乐源和镜像服务，稳定性受外部接口影响
- 当直连与回退源都不稳定时，冷启动解析仍可能出现较慢加载或失败

## 声明

- 本软件仅用于学习交流，禁止用于商业用图，否则后果自负。支持官方正版，此软件仅用于个人学习使用。
