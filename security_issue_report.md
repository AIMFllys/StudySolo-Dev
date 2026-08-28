---
name: 🐛 Bug 报告
about: 报告一个代码缺陷或异常行为
title: "[Bug] 仓库中存在多个潜在安全漏洞（路径穿越、不安全请求、日志凭证泄漏等）"
labels: ["bug", "status:todo", "security"]
assignees: ""
---

## 🐛 Bug 描述
通过对最新仓库代码进行自动化扫描（Semgrep/Bandit）及人工代码审查，发现在前端和后端代码中存在多个高风险及中风险的安全问题。主要包括：前端 Wiki 的路径穿越漏洞、不安全的正则表达式（潜在的 ReDoS）；后端动态导入可能导致任意代码执行、不安全使用 `urllib` 发起 HTTP 请求、Logger 日志可能泄露凭证/敏感信息、以及使用弱伪随机数生成器（Weak PRNG）生成验证码。

## 复现步骤

### 1. 前端 Wiki 路径穿越漏洞 (Path Traversal)
- **文件**: `frontend/src/lib/wiki.ts` (第 78 行 `getDocContent` 函数)
- **步骤**:
  1. 恶意用户或攻击者构造特定的 URL，例如 `/wiki/../../../etc/passwd`
  2. `slug` 参数被传入 `getDocContent` 函数中
  3. `path.join(WIKI_CONTENT_PATH, \`\${slug}.md\`)` 在未做目录包含校验的情况下，将路径解析到项目外部
  4. 导致读取系统任意文件内容（如未受权限限制）

### 2. 前端 Markdown ReDoS 风险
- **文件**: `frontend/src/lib/wiki.ts` (第 81 行)
- **步骤**:
  1. `fileContent.match(/^---\n([\s\S]*?)\n---\n/)` 使用了容易引起指数级回溯的正则表达式
  2. 提供一个以 `---` 开头且体积极大的恶意 Markdown 文件，缺少闭合的 `---`
  3. 造成 Node.js 事件循环长时间阻塞（ReDoS）

### 3. 后端动态导入导致潜在的任意代码执行
- **文件**: `backend/app/nodes/__init__.py` (第 34 行)
- **步骤**:
  1. `importlib.import_module(name)` 在加载节点模块时动态导入
  2. 如果 `name` 受到恶意影响，或者外部包劫持，可能执行不受信任的任意代码
  3. **需按照规范**使用正则白名单对 `name` 进行过滤，并配合 `# nosemgrep` 抑制误报

### 4. 后端不安全使用 `urllib` (Insecure Transport & HTTP 库规范)
- **文件**: `backend/app/services/workflow_generator.py` (第 8, 49-55 行)
- **步骤**:
  1. 发现了 `urllib.request.urlopen("http://127.0.0.1:7807/ingest/...")` 的使用
  2. 根据项目安全规范与 Semgrep 报告，必须使用 `httpx` 替代 `urllib` 来发起 HTTP 请求
  3. 且使用的是明文协议 `http://`，存在安全隐患

### 5. 后端日志敏感信息泄漏 (Logger Credential Leak)
- **文件**:
  - `backend/app/api/tokens.py:61`: 记录完整的 exception (`Failed to create API token: %s`)，可能包含凭证
  - `backend/app/middleware/auth.py:110`: 记录 `list(request.cookies.keys())`，存在暴露风险
  - `backend/app/services/agent_gateway/gateway.py:230`: 记录 `api_key_env`
  - `backend/app/services/api_token_service.py:202`: Token 相关的 exception 泄露
  - `backend/app/utils/token_counter.py:24`: Tiktoken 编码错误泄露
- **步骤**:
  1. 发生相关报错时，Logger 会将敏感参数输出到日志
  2. 如日志无额外加密或限制，可能导致敏感凭证暴露

### 6. 后端弱随机数生成器 (Weak PRNG)
- **文件**: `backend/app/services/email_service.py` (第 23 行)
- **步骤**:
  1. `return "".join(random.choices(string.digits, k=length))` 使用了标准的伪随机生成器 `random`
  2. 不适用于生成安全/验证相关的随机码（如 Email 验证码），应该使用 `secrets.choice`

## 期望行为
1. 前端处理动态文件路径时应使用 `path.resolve` 并且校验解析后的路径必须以预期的基准目录开头
2. 避免在前端正则表达式中使用会导致 ReDoS 的匹配逻辑
3. 后端动态导入需加上正则表达式白名单，并配置 `# nosemgrep` 注释
4. HTTP 请求应使用 `httpx`，并尽可能避免硬编码的明文 `http` 通信
5. 记录日志时脱敏动态变量或 exception 详细内容，避免凭证泄露
6. 验证码生成采用安全的 `secrets` 模块替代 `random`

## 实际行为
如上述复现步骤所述，各处代码中留存了上述安全隐患，触发了 Bandit 与 Semgrep 的扫描阻断。

## 截图/日志
```text
# Semgrep
app/nodes/__init__.py
❯❱ python.lang.security.audit.non-literal-import.non-literal-import
      ❰❰ Blocking ❱❱
      Untrusted user input in `importlib.import_module()` function allows an attacker to load arbitrary code.

app/services/workflow_generator.py
❯❱ python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
      ❰❰ Blocking ❱❱
      Detected a dynamic value being used with urllib.

app/api/tokens.py (及其他)
❯❱ python.lang.security.audit.logging.logger-credential-leak.python-logger-credential-disclosure
      ❰❰ Blocking ❱❱
      Detected a python logger call with a potential hardcoded secret...

# Bandit
>> Issue: [B311:blacklist] Standard pseudo-random generators are not suitable for security/cryptographic purposes.
   Location: app/services/email_service.py:23:19
```

## 环境信息
- **操作系统**: Ubuntu / CI 扫描环境
- **部署环境**: 本地开发 / 生产环境
- **工具版本**:
  - `bandit`
  - `semgrep`
  - `Node.js` 及 `Python 3.12.x`

## 附加信息
根据项目的安全规范记忆：
- *To satisfy backend automated security scanning (Semgrep/Bandit), use httpx instead of urllib for HTTP requests...*
- *When handling dynamic file paths in the frontend... always use path.resolve and verify that the resolved path starts with the expected base directory to prevent path traversal vulnerabilities.*
- *secure dynamic imports with regex whitelisting alongside # nosemgrep suppression comments.*
建议优先对上述阻塞级别的漏洞（Blocking findings）进行修复。
