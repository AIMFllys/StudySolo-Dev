---
name: 🐛 Bug 报告 (Security Vulnerabilities)
about: 报告一个代码缺陷或异常行为
title: "[Bug] 多个潜在的安全漏洞报告"
labels: ["bug", "status:todo", "security"]
assignees: ""
---

## 🐛 Bug 描述
对代码库的审计中发现了多个潜在的安全问题，包括硬编码的敏感信息/凭证泄漏、可能导致任意代码执行的动态导入、不安全的网络请求（可能导致 SSRF 和信息泄漏），以及可能的目录遍历 (Path Traversal) 和正则表达式拒绝服务攻击 (ReDoS)。

## 发现的安全问题

### 1. 目录遍历漏洞 (Path Traversal) - Frontend Wiki System
**位置:** `frontend/src/lib/wiki.ts` (在 `getDocContent` 等函数中)
**描述:** `getDocContent` 函数使用 `path.join(WIKI_CONTENT_PATH, \`${slug}.md\`)` 读取文件，但没有检查解析后的绝对路径是否仍然在 `WIKI_CONTENT_PATH` 目录下。这允许攻击者通过传递类似 `../../../../etc/passwd` 的 `slug` 来读取服务器上的任意文件。
**期望行为:** 使用 `path.resolve` 规范化路径，并检查结果路径是否以 `WIKI_CONTENT_PATH` 开头。

### 2. 动态 `urllib` 使用可能导致 SSRF 和任意文件读取
**位置:** `backend/app/services/workflow_generator.py`
**描述:** 在 `generate_workflow_core` 和相关逻辑中使用了 `urllib.request.urlopen` 来执行动态构建的请求。`urllib` 支持 `file://` 等协议，恶意构造的 URL 可能会导致任意文件读取或服务器端请求伪造 (SSRF)。此外，目标 URL 使用了不安全的 HTTP 协议 (`http://127.0.0.1:7807/ingest/...`)。
**期望行为:** 应将请求改为 HTTPS。为了防止由于 `urllib` 特性带来的安全隐患，建议使用 `httpx` (并配置白名单) 或通过 `# nosemgrep` 配合 URL 强校验来消除隐患。

### 3. 日志可能泄露敏感信息或凭据
**位置:**
- `backend/app/api/tokens.py` (line 61)
- `backend/app/middleware/auth.py` (lines 110, 123)
- `backend/app/services/agent_gateway/gateway.py` (line 230)
- `backend/app/services/api_token_service.py` (line 202)
- `backend/app/utils/token_counter.py` (line 24)
**描述:** Logger 记录了包括 Token、异常内容和系统环境信息（如 `api_key_env`）。如果这些日志中包含了用户会话凭据、Token，将可能导致账户接管或其他泄露事件。
**期望行为:** 避免在日志中直接记录可能包含敏感凭据的变量，或在记录前对其进行模糊化处理。

### 4. `importlib.import_module()` 不安全的动态导入
**位置:** `backend/app/nodes/__init__.py` (line 34)
**描述:** 使用 `importlib.import_module(name)` 时，没有对 `name` 进行严格的正则表达式或白名单限制。如果有恶意输入控制了 `name`，可能加载任意模块导致任意代码执行。
**期望行为:** 建议实现一个安全的正则表达式白名单 (如 `^[a-zA-Z0-9_.]+$`) 并且限制根包名，再配合 `# nosemgrep` 注释以抑制误报。

### 5. 潜在的正则表达式拒绝服务 (ReDoS)
**位置:** `frontend/src/features/workflow/utils/parse-plan-xml.ts` (line 28)
**描述:** 在 `extractBetweenTags` 中动态构造了正则表达式 `new RegExp(\`<\${tag}[^>]*>([\\s\\S]*?)</\${tag}>\`, 'i')`。如果 `tag` 受到恶意输入控制，可能导致极高的正则匹配计算复杂度，从而阻塞线程。
**期望行为:** 验证 `tag` 只包含字母或合法字符，并避免过于复杂的动态正则表达式构建。

## 复现步骤
（参阅上述漏洞描述）
1. Path Traversal: 访问 API 传入类似于 `..%2f..%2f..%2f..%2fetc%2fpasswd` 的 slug。
2. 日志/其他问题：检查后端运行日志文件，以及通过 Semgrep/Bandit 对代码库进行扫描以验证规则命中。

## 环境信息
- **操作系统**: [所有]
- **浏览器**: [所有]
- **Node.js 版本**: [所有]
- **Python 版本**: [所有]
- **部署环境**: [所有]

## 附加信息
请尽快审查并修复上述安全隐患，防止在生产环境遭到利用。建议遵循仓库记忆 (Memory) 中的自动化安全扫描修复建议（如使用 `httpx`、日志脱敏、白名单校验等）。
