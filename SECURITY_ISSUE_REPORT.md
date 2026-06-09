---
name: 🐛 Bug 报告
about: 报告一个代码缺陷或异常行为
title: "[Bug] 多处严重安全漏洞 (路径遍历、敏感信息泄露、不安全的HTTP请求、动态模块导入)"
labels: ["bug", "security", "status:todo"]
assignees: ""
---

## 🐛 Bug 描述
通过结合静态分析工具 (Semgrep / Bandit) 与代码审查，我们在后端的日志记录、网络请求、动态加载以及前端的文档读取机制中发现了多个潜在的安全问题。这些漏洞可能导致任意文件读取、敏感凭据泄露以及恶意代码执行。

## 发现的安全问题及复现步骤

### 1. 前端 Wiki 系统的路径遍历漏洞 (Path Traversal)
- **文件路径**: `frontend/src/lib/wiki.ts` - `getDocContent` 函数
- **问题描述**: `getDocContent` 方法直接将用户输入或未经过滤的路由参数 `slug` 通过 `path.join` 拼接到根目录，未进行任何限制：
  ```typescript
  const filePath = path.join(WIKI_CONTENT_PATH, `${slug}.md`);
  ```
- **复现步骤**:
  1. 通过 API 或路由构造类似 `../../../etc/passwd` 的 `slug` 参数。
  2. 若系统部署在具备文件系统访问权限的环境中，将导致任意文件读取。
- **修复建议**: 使用 `path.resolve` 规范化路径，并严格校验解析后的路径必须以 `WIKI_CONTENT_PATH` 为前缀。

### 2. 后端日志记录导致的敏感信息泄露 (Credential Leak via Logging)
- **文件路径**:
  - `backend/app/api/tokens.py` (Line 61)
  - `backend/app/middleware/auth.py` (Line 110, 123)
  - `backend/app/services/agent_gateway/gateway.py` (Line 230)
  - `backend/app/services/api_token_service.py` (Line 202)
  - `backend/app/utils/token_counter.py` (Line 24)
- **问题描述**: 多处 `logger.exception` 和 `logger.debug` 直接记录了可能包含敏感数据的变量。例如，API Token 创建失败时的异常信息、用户请求中的所有 Cookies 键名以及未配置的 API 密钥的环境变量名等。
- **复现步骤**:
  1. 触发一次 Token 创建失败或携带大量 Cookie 的未授权请求。
  2. 查看后端服务器日志，即可发现敏感信息被明文打印。
- **修复建议**: 避免在日志中记录可能包含敏感信息的动态变量，或通过 `# nosemgrep` 注释压制已经过脱敏处理的安全日志。

### 3. 不安全的 HTTP 请求与动态 `urllib` 使用
- **文件路径**: `backend/app/services/workflow_generator.py` (Line 49-55)
- **问题描述**:
  - Bandit 报告：使用 `urllib.request.urlopen` 请求硬编码的 `http://` 地址，未使用加密的 `https://` (B310)。
  - Semgrep 报告：动态加载的参数配合 `urllib` 存在任意协议（如 `file://`）读取风险。
- **复现步骤**:
  1. 触发 `_debug_log` 写入事件，此时会向本地 `127.0.0.1:7807` 发起 HTTP 请求。
- **修复建议**: 遵循开发规范，使用 `httpx` 替代 `urllib` 发起 HTTP 请求。

### 4. 动态加载模块导致的代码执行风险
- **文件路径**: `backend/app/nodes/__init__.py` (Line 34)
- **问题描述**: 使用 `importlib.import_module(name)` 动态加载 Node 模块。如果 `name` 被恶意用户控制，可以加载并执行任意 Python 代码。
- **复现步骤**:
  1. 检查节点自动注册机制。
- **修复建议**: 增加基于正则表达式的白名单校验逻辑（如确保 `name` 仅符合特定层级的模块命名），并配合 `# nosemgrep` 抑制警告。

### 5. 服务硬编码绑定所有网络接口
- **文件路径**: `backend/app/main.py` (Line 80)
- **问题描述**: Bandit 报警提示 `uvicorn.run("app.main:app", host="0.0.0.0", port=2038, reload=True)`。
- **修复建议**: 本地开发或测试服务器应默认绑定 `127.0.0.1`。如需对外暴露可配置为环境变量。


## 期望行为
1. 前端：对于所有动态文件路径进行安全解析与范围限制（`path.resolve` + `startsWith` 校验）。
2. 后端：日志记录只包含非敏感状态信息；模块导入有严格校验；废弃 `urllib` 全面使用 `httpx`；开发配置绑定本地环回接口。

## 实际行为
系统多处存在可能被利用或违反安全审计规则的代码实践。

## 环境信息
- **操作系统**: 不限
- **部署环境**: 本地开发 / 生产环境
- **工具链**: Semgrep / Bandit
