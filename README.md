# Terra Chat

[在线体验](https://furry-chatbot.vercel.app/) · [检索实现](lib/rag/README.md) · [评测方法](evals/README.md) · [流式渲染](docs/artifacts.md)

Terra Chat 是一个文档问答工具。上传项目资料后，可以按关键词查找原文，也可以接入自己的模型，跨文档提问。点回答里的 **S1**、**S2** 可以查看原文，核对文件名和页码。没有页码的文件会显示片段编号。

## 免密钥试用

1. 打开[在线工作台](https://furry-chatbot.vercel.app/)，点示例问题「向量检索超时了怎么办？」
2. 点 **S1** 查看原文，再点「下一条」切换到第二处引用。
3. 新建对话，上传一个 UTF-8 编码的 TXT 或 Markdown 文件，输入文件里出现过的项目名。

默认的「资料直查」直接返回匹配的段落。上传自己的资料后，这个对话就不再检索内置示例。

浏览器需要允许本站使用 Cookie 才能进入对话。禁用 Cookie 时可以查看[只读示例](https://furry-chatbot.vercel.app/welcome)，允许后点「打开对话」即可开始。

![在回答中打开 S1，核对向量检索超时处理的原文](docs/images/reader-source.png)

## 连接模型

在「连接模型」中选择协议，填写服务商的接口地址、密钥和模型 ID。回到对话，在输入框下方切换模型。支持 OpenAI Responses、兼容 Chat Completions 的接口、Anthropic Messages 和阿里云百炼。生产环境要求使用公网 HTTPS 接口。

密钥在服务端加密保存。生成回答时，请求会把密钥、相关对话与资料片段发送到你指定的模型接口，费用由服务商按你的账户计收。建议先注册再添加密钥，访客清除浏览器数据后可能无法再管理原会话和密钥。分享对话前请检查消息中已经出现的引文。

## 实现细节

- **资料范围**　同一项目下的对话可以检索共享资料，临时附件只在当前对话可见。同一用户重复上传相同文件时可以复用索引。每次查看原文都会重新校验权限。
- **混合检索**　查询向量化和中文全文检索并行执行，再用倒数排名融合算法（RRF）合并结果。一路超时会取消进行中的查询，另一路仍可返回。两路都失败时返回检索错误。详见[检索与引用](lib/rag/README.md)。
- **评测**　可以离线回放不同重排阈值，比较每个阈值下保留的证据数量和无答案题的误检率。见[历史样本与回放命令](evals/README.md#离线回放重排阈值)。
- **流式文档**　生成时按帧合并文本，切到编辑状态时才加载编辑器。用固定输入统计 Markdown 解析次数，用生产构建清单统计首屏脚本大小。见[测试与性能](docs/artifacts.md#测试与性能)。

## 本地启动

准备 Node.js 24、pnpm 9.12.3 和支持 pgvector 的 PostgreSQL。中文分词使用 jieba-wasm，服务端构建会把对应的 WebAssembly 文件一并打包。

```bash
pnpm install --frozen-lockfile
cp -n .env.example .env.local
```

在 `.env.local` 填写 `POSTGRES_URL` 和 `AUTH_SECRET`。数据库用户需能使用 vector 扩展。若要保存模型设置，再填写 `ENCRYPTION_KEY`。两项密钥分别用 `openssl rand -base64 32` 生成，妥善保管。资料直查无需配置对象存储、外部解析或模型服务。

```bash
pnpm db:migrate
pnpm dev
```

访问 [localhost:3000](http://localhost:3000)。本地用 `pnpm start` 验证生产包时，先将 `NEXTAUTH_URL` 设为本机实际访问的回环地址。**`pnpm build` 先执行数据库迁移**，构建前务必核对目标数据库。Vercel 上的生成式对话使用 BotID 校验。资料直查走专用检索接口，两种路径都检查会话归属和消息配额。

| 功能 | 条件 |
| --- | --- |
| 访客试用 | 每小时最多 60 条消息，最多保存 20 份 TXT 或 Markdown，每份不超过 64 KB |
| 项目与对话资料 | 小文本可直接写入 PostgreSQL。非文本上传需登录。图片存入公开的对象存储，知识文件使用独立的私有存储 |
| 向量索引和外部解析 | 需要私有对象存储和智谱向量化服务。PDF、DOCX、XLSX、PPTX 还需 LlamaCloud。托管平台的请求体限制可能低于应用上限 |
| 远程重排 | 百炼工作空间的密钥和接口地址。相关度阈值默认关闭 |
| 可选服务 | Redis、Tavily 和图片生成的配置见 [.env.example](.env.example) |

## 验证

```bash
pnpm lint
pnpm exec tsc --noEmit
pnpm test:unit
pnpm test:artifacts
pnpm eval:rag:smoke
```

[数据库与浏览器工作流](.github/workflows/playwright.yml) 创建独立的 pgvector 测试库，执行迁移、[数据库集成测试](evals/README.md#可选的本地-postgresql-集成测试)和 Playwright。模型连接测试只用本地 HTTP 服务模拟模型的流式响应，前端、服务端、模型 SDK 和引用解析仍使用项目代码。

在支持 Playwright 的系统上使用专用测试库，先完成迁移并关闭已有开发服务器，再执行以下命令。用例会写入用户和对话数据。

```bash
pnpm exec playwright install --with-deps chromium
pnpm test
pnpm exec playwright show-report
```

`pnpm perf:artifacts` 读取最近一次生产构建并运行本地压力测试。外部检索评测可能产生费用，先阅读[数据集和服务要求](evals/README.md)。

<details>
<summary>在 Ubuntu 26.04 上运行浏览器测试</summary>

<a name="ubuntu-2604"></a>

仓库当前锁定的 Playwright 1.51 安装器不支持 Ubuntu 26.04，这个环境下请跳过上面的 `install --with-deps`。在 WSL2 Ubuntu 26.04 上，若 Chromium 启动时报缺少 `libnss3.so`、`libnssutil3.so` 或 `libnspr4.so`，可以先安装相应的系统库。

```bash
sudo apt-get update
sudo apt-get install -y libnss3 libnspr4
```

如果 `~/.cache/ms-playwright` 中还没有 Chromium，可以临时指定 Ubuntu 24.04 作为下载平台。已有缓存可跳过这一步。

```bash
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 \
  pnpm exec playwright install chromium
```

下载完成后直接运行测试。

```bash
pnpm test

# 只运行项目知识库流程
PLAYWRIGHT=True pnpm exec playwright test tests/e2e/projects.test.ts \
  --project=e2e --workers=1
```

如果浏览器仍无法启动，可以检查还有哪些动态库缺失。

```bash
find ~/.cache/ms-playwright -path "*/chrome-linux/headless_shell" -type f \
  -exec ldd {} \; | grep "not found"
```

仓库的 GitHub Actions 工作流在 Ubuntu 24.04 上安装 Chromium 并运行 `pnpm test`。

</details>

## 相关文档

[项目文档目录](docs/README.md) · [开发约定](AGENTS.md) · [变更记录](openspec/changes/)
