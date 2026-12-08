# 新闻台 · NewsDesk

给 [aurabot](https://github.com/) 插件用的一块「新闻面板」：按自己的口味抓一批新闻，在面板里翻，点一下重新抓一轮，也能在 QQ 里用 `/新闻` 直接看列表。

> **依赖：需要 aurabot 插件作为基础。**
> 这不是独立的桌面软件，也不是单独能跑的网页。它靠 aurabot 的模块机制挂进去——`api.route()` 提供接口、`panel.js` 渲染面板、`api.command()` 注册聊天命令。没有 aurabot 就不成立。

## 它长什么样

- 面板里一列卡片：标题、来源、时间，点标题跳原文
- 顶部一行「上次抓：时间、共 N 条」，两个按钮：**重新抓一轮**、**刷新列表**
- 抓取在后台跑 `feed.mjs`，结果写进一个 `news.json`，面板和聊天读的是同一份

## 目录

```
module/          aurabot 模块本体
  index.mjs      模块入口：路由 /items、/rebuild，命令 /新闻
  panel.js       面板界面
fetcher/         抓取侧，可以脱离 aurabot 单独跑
  feed.mjs       拉 RSS、打分、挑条目、写 news.json / news.md
  push-qq.mjs    把当天那几条推到 QQ
  interests.example.json  口味配置示例
```

## 安装

1. 把 `module/` 整个放进 aurabot 的模块目录，一般长这样：

```
<aurabot 数据目录>/modules/newsdesk/
  index.mjs
  panel.js
```

2. 把 `fetcher/` 放到任意目录，装依赖：

```bash
cd fetcher && npm install
```

3. 告诉模块数据在哪。模块默认用 `D:/Aurabot/news`，换地方就设环境变量：

```bash
NEWSDESK_DIR=D:/Aurabot/news
```

`feed.mjs` 里的 `DIR` 认同一个变量，所以抓取端和面板端指到一处就行。

4. 把 `interests.example.json` 复制成 `interests.json`，按自己的口味改权重和关键词。

5. 重启 aurabot，菜单里会多出「新闻台」。

## 口味怎么调

`interests.json` 决定什么算「值得看」：

```json
{
  "maxItems": 20,
  "perSourceCap": 3,
  "windowHours": 24,
  "topics": [
    { "name": "科技", "weight": 10, "words": ["AI", "大模型", "GPU"] }
  ]
}
```

- `weight` 越大越靠前
- `words` 命中标题就加分，命中越多分越高
- `maxItems` 一次最多挑几条，`perSourceCap` 单个源最多占几条，`windowHours` 只看最近多少小时

想换源，改 `feed.mjs` 顶部的 `FEEDS` 数组，加 `{ name, url, fallback }` 就行，国外源加 `foreign: true` 走代理。

## 默认抓哪些源

IT之家、36氪、爱范儿、机核、Steam（国内）；The Verge、Ars Technica、RPS、Yanko Design、Hackaday（走代理）。

## 注意

- 抓取要有网；国外源需要代理，脚本会自己探测常见的本地代理端口，也可以用 `HTTPS_PROXY` 指定
- `news.json`、`seen.json`、`feedback.json` 都是本地状态，别提交进 git
- 面板里点的「感兴趣/不感兴趣」会改动权重，反馈记在 `feedback.json`

## 许可

MIT
