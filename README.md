# Terra Chat

[在线体验](https://furry-chatbot.vercel.app/) · [检索实现](lib/rag/README.md) · [评测方法](evals/README.md) · [流式渲染](docs/artifacts.md)

用对话查阅项目资料。点击回答中的 **S1** 可以打开引用段落，核对文件名、页码或段落编号，再切换到下一条出处。

**免密钥体验**　打开首页，点「向量检索超时了怎么办？」。也可以上传一份 UTF-8 的 TXT 或 Markdown，输入文件中出现过的项目名。默认的「资料直查」只展示匹配的原文。当前对话有自己的资料后，检索范围就不再包含示例。

浏览器需要允许本站使用 Cookie 才能进入对话。不保存 Cookie 的客户端会看到[只读示例](https://furry-chatbot.vercel.app/welcome)，不会创建访客账号。用浏览器打开后，点「打开对话」即可开始。

![在回答中打开 S1，核对向量检索超时处理的原文](docs/images/reader-source.png)

## 连接模型

在「连接模型」中选择协议，填写服务商的 API 基址、密钥和模型 ID。回到对话，在输入框下方切换模型。支持 OpenAI Responses、兼容 Chat Completions 的接口、Anthropic Messages 和阿里云百炼。生产环境要求使用公网 HTTPS 接口。

密钥在服务端加密保存。生成回答时，请求会把密钥、相关对话与资料片段发送到你指定的模型接口，费用由服务商按你的账户计收。建议先注册再添加密钥，访客清除浏览器数据后可能无法再管理原会话和密钥。分享对话前请检查消息中已经出现的引文。

## 实现细节

- **资料范围**　同一用户重复上传已就绪的相同内容时复用索引。项目和对话可以各自关联同一份资料。移除一个关联后，其他关联继续有效。打开原文时服务端重新检查访问权限。
- **混合检索**　向量查询和中文全文查询并行执行，RRF 合并排名。一路超时会取消进行中的查询，另一路仍可返回。两路都失败时返回检索错误。详见[检索与引用](lib/rag/README.md)。
- **评测**　可以离线回放不同重排阈值，检查保留了多少段证据，多少道无答案题仍有返回。见[历史样本与回放命令](evals/README.md#离线回放重排阈值)。
- **流式文档**　预览和编辑分开加载，按批合并增量文本。可用固定输入重放 Markdown 解析，另从 Next.js 生产构建清单统计入口 JS。见[测试与性能](docs/artifacts.md#测试与性能)。

## 本地启动

使用 Node.js 24、pnpm 9.12.3 和支持 pgvector 的 PostgreSQL。中文分词使用 jieba-wasm，服务端构建会把对应的 WebAssembly 文件一并打包。

```bash
pnpm install --frozen-lockfile
cp -n .env.example .env.local
```

在 `.env.local` 填写 `POSTGRES_URL` 和 `AUTH_SECRET`。数据库用户需能使用 vector 扩展。若要保存模型设置，再填写 `ENCRYPTION_KEY`。两项密钥分别用 `openssl rand -base64 32` 生成，妥善保管。直查无需 Blob、外部解析或模型服务。

```bash
pnpm db:migrate
pnpm dev
```

访问 [localhost:3000](http://localhost:3000)。本地用 `pnpm start` 验证生产包时，先将 `NEXTAUTH_URL` 设为本机实际访问的回环地址。**`pnpm build` 先执行数据库迁移**，构建前务必核对目标数据库。Vercel 上的生成式对话使用 BotID 校验。资料直查走专用检索接口，两种路径都检查会话归属和消息配额。

| 功能 | 条件 |
| --- | --- |
| 访客试用 | 每小时最多 60 条消息，最多保存 20 份 TXT 或 Markdown，每份不超过 64 KB |
| 项目与对话资料 | 小文本可直接写入 PostgreSQL。非文本上传需登录。图片使用公开 Blob，知识文件使用独立私有 Blob |
| 向量索引和外部解析 | 私有 Blob、智谱 Embedding。PDF、DOCX、XLSX、PPTX 还需 LlamaCloud。托管平台的请求体限制可能低于应用上限 |
| 远程重排 | 百炼工作空间的密钥和基址。相关度阈值默认关闭 |
| 可选服务 | Redis、Tavily 和图片生成的配置见 [.env.example](.env.example) |

## 验证

```bash
pnpm lint
pnpm exec tsc --noEmit
pnpm test:unit
pnpm test:artifacts
pnpm eval:rag:smoke
```

[数据库与浏览器工作流](.github/workflows/playwright.yml) 创建独立的 pgvector 测试库，执行迁移、[数据库集成测试](evals/README.md#可选的本地-postgresql-集成测试)和 Playwright。模型连接测试使用本地 HTTP 服务模拟流式返回，前端、服务端、模型 SDK 和引用解析走实际代码。

在支持 Playwright 的系统上使用专用测试库，先完成迁移并关闭已有开发服务器，再执行以下命令。用例会写入用户和对话数据。

```bash
pnpm exec playwright install --with-deps chromium
pnpm test
pnpm exec playwright show-report
```

`pnpm perf:artifacts` 读取最近一次生产构建并运行本地压力测试。外部检索评测可能产生费用，先阅读[数据集和服务要求](evals/README.md)。

### Ubuntu 26.04

仓库当前锁定的 Playwright 1.51 安装器不支持 Ubuntu 26.04，因此不要运行 `install --with-deps`。在 WSL2 Ubuntu 26.04 上，若 Chromium 启动时报缺少 `libnss3.so`、`libnssutil3.so` 或 `libnspr4.so`，安装以下两个系统包即可：

```bash
sudo apt-get update
sudo apt-get install -y libnss3 libnspr4
```

如果 `~/.cache/ms-playwright` 中还没有 Chromium，再用 Ubuntu 24.04 fallback 下载浏览器；已有浏览器缓存时跳过此步：

```bash
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 \
  pnpm exec playwright install chromium
```

安装完成后直接运行测试，不需要继续设置 fallback：

```bash
pnpm test

# 只运行项目知识库流程
PLAYWRIGHT=True pnpm exec playwright test tests/e2e/projects.test.ts \
  --project=e2e --workers=1
```

如果浏览器仍无法启动，用以下命令检查其他缺失的动态库：

```bash
find ~/.cache/ms-playwright -path "*/chrome-linux/headless_shell" -type f \
  -exec ldd {} \; | grep "not found"
```

上述两包安装完成后，项目知识库聚焦用例已在 WSL2 Ubuntu 26.04 上通过。GitHub Actions 工作流仍会在受支持的 runner 上安装 Chromium 并运行 `pnpm test`。

## 相关文档

[项目文档目录](docs/README.md) · [开发约定](AGENTS.md) · [变更记录](openspec/changes/)
