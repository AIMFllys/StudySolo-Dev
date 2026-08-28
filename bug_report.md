---
name: 🐛 Bug 报告
about: 报告一个代码缺陷或异常行为
title: "[Bug] 仓库中存在多处潜在的安全漏洞 (Security Vulnerabilities)"
labels: ["bug", "status:todo", "security"]
assignees: ""
---

## 🐛 Bug 描述
结合最新代码分析与安全扫描工具 (Semgrep/Bandit) 的结果，仓库的后端与前端中存在多处潜在的安全问题，包括：敏感信息硬编码输出/日志泄漏、动态模块导入风险、不安全的 `urllib` 使用、以及潜在的目录遍历（Path Traversal）和 ReDoS 风险。

## 复现步骤

### 问题 1: 后端日志存在敏感信息泄漏风险
1. 打开以下文件并搜索 `logger` 调用：
   - `backend/app/api/tokens.py` (line 61)
   - `backend/app/middleware/auth.py` (lines 110, 123)
   - `backend/app/services/agent_gateway/gateway.py` (line 230)
   - `backend/app/services/api_token_service.py` (line 202)
   - `backend/app/utils/token_counter.py` (line 24)
2. 发现日志记录中存在可能暴露敏感凭证或动态用户输入的硬编码和拼接变量（如 `%s` 直接拼接 token id、API Key 环境变量等）。

### 问题 2: 后端存在未受信的动态模块导入 (Arbitrary Code Execution Risk)
1. 打开 `backend/app/nodes/__init__.py` (line 34)。
2. 查看 `importlib.import_module(name)`。
3. `name` 的值来自于未经验证的动态目录结构扫描，缺乏正则表达式白名单限制。此操作容易导致加载不受信任的任意代码，带来安全隐患（需配合 `# nosemgrep` 抑制）。

### 问题 3: 后端使用不安全的 `urllib` (SSRF / File Read Risk)
1. 打开 `backend/app/services/workflow_generator.py` (line 49, 55)。
2. 查看针对 `Request` 与 `urlopen` 的调用。
3. 代码使用了 `urllib` 并且允许不可信或动态控制的输入。`urllib` 支持 `file://` 协议，易被攻击者滥用读取任意服务器文件。根据安全建议，应使用 `httpx` 代替 `urllib` 进行 HTTP 请求。

### 问题 4: 前端 Wiki 系统存在潜在目录遍历漏洞 (Path Traversal Risk)
1. 打开 `frontend/src/lib/wiki.ts`。
2. 查找 `getDocContent(slug: string)` 函数。
3. 发现路径拼接方式为 `const filePath = path.join(WIKI_CONTENT_PATH, \`${slug}.md\`);`。
4. 如果攻击者能够通过某种手段操控 `slug` 的值为类似 `../../../etc/passwd` 或者越权读取项目内的其他敏感文件，单纯的 `path.join` 将会被绕过。未通过 `path.resolve` 规范化并校验根目录边界，存在目录遍历安全隐患。

## 期望行为
1. **日志安全**：日志不应该记录动态变量中的敏感数据，或者应作掩码（Masking）处理。
2. **模块导入安全**：`importlib.import_module()` 的目标应该经过正则表达式白名单严格过滤验证。
3. **HTTP 客户端**：后端统一使用 `httpx` 进行外部 HTTP 通信，避免 `urllib` 的协议滥用。
4. **路径安全**：前端处理动态文件路径时，必须使用 `path.resolve` 结合严格的根目录包含（`.startsWith()`）验证，以阻断目录遍历攻击；并且应当避免在未验证输入的情况下构造动态正则以防 ReDoS。

## 实际行为
代码目前存在上述被 Semgrep 和审计规则标记的安全风险，在生产环境中可能遭受恶意攻击。

## 截图/日志
```json
// Semgrep 扫描结果截取
{
  "path": "app/nodes/__init__.py",
  "line": 34,
  "message": "Untrusted user input in `importlib.import_module()` function allows an attacker to load arbitrary code...",
  "severity": "WARNING"
},
{
  "path": "app/services/workflow_generator.py",
  "line": 55,
  "message": "Detected a dynamic value being used with urllib. urllib supports 'file://' schemes, so a dynamic value controlled by a malicious actor may allow them to read arbitrary files...",
  "severity": "WARNING"
}
```

## 环境信息
- **操作系统**: 不限
- **浏览器**: 不限
- **Node.js 版本**: /
- **Python 版本**: /
- **部署环境**: 全环境通用

## 附加信息
这是结合代码自动化静态审计（Semgrep）以及仓库安全开发规范（基于 httpx 的使用规范、Path traversal 拦截规范）得到的综合安全分析报告，请尽快评估并修复。
