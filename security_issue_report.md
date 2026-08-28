---
title: "[Bug] 仓库存在多个潜在安全漏洞 (涵盖凭证泄露、路径遍历、任意代码执行等)"
labels: ["bug", "status:todo", "security"]
---

## 🐛 Bug 描述
对代码库深入结合文档及安全扫描结果后，发现前端和后端均存在多个高危/中危的安全漏洞，影响系统稳健性和数据安全，需要尽快进行全面修复。漏洞类型主要包含：
1. 日志敏感凭证泄露 (后端)。
2. 动态加载模块导致任意代码执行风险 (后端)。
3. 使用不安全的协议与潜在的 SSRF/目录读取风险 (后端)。
4. `X-Forwarded-For` 头解析导致的 IP 伪造与速率限制绕过风险 (后端)。
5. `RegExp` 动态构造带来的 ReDoS 漏洞 (前端)。
6. 读取 Markdown 文件时存在的路径遍历漏洞 (前端)。
7. 不安全字符串格式化拼接引发篡改风险 (前端)。

## 复现步骤
1. 安装并运行代码分析扫描工具：
   ```bash
   pip install bandit semgrep
   semgrep scan --config auto backend/
   semgrep scan --config auto frontend/
   bandit -r backend/
   ```
2. 检查 `backend/app/services/audit_logger.py` 中关于 `X-Forwarded-For` 处理的代码。
3. 结合仓库的 `AGENTS.md` (Memory) 中的安全指导建议对比现有实现。

## 期望行为
1. **防止凭证及敏感信息泄露：** 在 `logger` 等日志中不记录包含敏感数据的异常或凭证，如 Token、Cookie、API 密钥名等。
2. **防范任意代码执行：** `importlib.import_module` 若需动态导入模块，应结合正则表达式白名单进行过滤控制，并加上 `# nosemgrep` 抑制标记。
3. **修复后端 HTTP 请求安全与 SSRF 风险：** 应强制使用 `httpx` (替代 `urllib`) 及确保所有请求指向安全的 `https://` 协议，以满足项目自动扫描指南。
4. **修复防伪造 IP (后端)：** 解析 Client IP 时，禁止手动提取不受信任的 `X-Forwarded-For`，必须使用 `request.client.host` 配合 ASGI 反向代理请求头中间件解析，以防止 IP 伪造和绕过限流。
5. **修复路径遍历 (前端 Wiki)：** 在解析用户传入的 `slug` 等读取 Markdown 文件路径时，需用 `path.resolve` 方法，并验证最终解析的绝对路径必须以 `WIKI_CONTENT_PATH` 为前缀。
6. **防范 ReDoS (前端)：** 动态构造 `new RegExp` 的变量应进行逃逸处理或者使用硬编码正则表达式，避免触发恶意回溯导致阻塞主线程。

## 实际行为
现有代码未能满足安全要求，以下为具体问题点与文件位置：

### Backend Security Findings
1. **`backend/app/api/tokens.py`** (Semgrep: `python-logger-credential-disclosure`)
   - `logger.exception("Failed to create API token: %s", exc)` 可能泄露包含敏感数据的异常详情。
2. **`backend/app/middleware/auth.py`** (Semgrep)
   - 记录 `request.cookies.keys()` 及路径 Token 信息可能造成凭证泄露。
3. **`backend/app/nodes/__init__.py`** (Semgrep: `non-literal-import`)
   - `importlib.import_module(name)` 使用了不受信任的用户输入 `name`，具有加载任意代码/本地模块的安全隐患。
4. **`backend/app/services/agent_gateway/gateway.py`** (Semgrep)
   - `logger.warning` 在记录 `api_key_env` 时暴露了 Agent 获取 API Key 的环境变量名称。
5. **`backend/app/services/api_token_service.py`** (Semgrep)
   - 记录 Token 生成时包含了 `token_id`。
6. **`backend/app/services/workflow_generator.py`** (Semgrep/Bandit)
   - 使用了 `urllib.request.urlopen` 和 `Request("http://127.0.0.1...")`。`urllib` 会由于支持 `file://` 等协议受到攻击，项目指南明确提出需替换为 `httpx`。
7. **`backend/app/utils/token_counter.py`** (Semgrep)
   - tiktoken 异常回退日志可能泄露明文数据。
8. **`backend/app/services/audit_logger.py`** (Codebase & Memory Guidance)
   - `request.headers.get("x-forwarded-for")` 被直接手动解析来提取 `ip_address`。根据项目规范，必须直接依赖 `request.client.host`（通过 Uvicorn `--proxy-headers` 信任机制）以防 IP 欺骗。

### Frontend Security Findings
1. **`frontend/src/features/workflow/utils/parse-plan-xml.ts`** (Semgrep: `detect-non-literal-regexp`)
   - `new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i')` 中的 `tag` 是动态传入且未验证的参数，容易引发正则表达式拒绝服务（ReDoS）攻击。
2. **`frontend/src/lib/wiki.ts`** (Semgrep: `path-join-resolve-traversal` & Memory Guidance)
   - `path.join(WIKI_CONTENT_PATH, \`\${slug}.md\`)` 等处的调用使用了不受控制的用户输入，未使用 `path.resolve` 也未做路径范围限定，直接使用会遭受路径穿越漏洞（如 `slug` 传入 `../../../`）。
3. **`frontend/src/services/workflow.service.ts`** (Semgrep: `unsafe-formatstring`)
   - 使用包含非字面量对象的字符串作为格式化参数：`console.error(\`[\${options.logLabel}] HTTP\`, ...)`，增加日志注入或覆盖被忽略的风险。

## 环境信息
- **扫描工具**: semgrep, bandit
- **部署环境**: 本地开发 / Vercel 预览 / 生产环境

## 附加信息
本项目具有比较严格的安全及合规要求：
- 前端处理动态文件路径时必须使用 `path.resolve` 且检查其以预期目录起始以防止路径遍历。
- 避免使用未验证的输入动态构造正则表达式。
- 安全抑制动态导入必须具有正则表达式白名单，并且搭配 `# nosemgrep` 抑制。
- 后端推荐使用 `httpx` 而不是 `urllib` 进行请求。
- 解析Client IP必须依靠代理头处理，禁止手写解析。
