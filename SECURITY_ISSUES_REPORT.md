---
name: 🐛 Bug 报告
about: 报告一个代码缺陷或异常行为
title: "[Bug] 仓库代码中存在多个潜在安全问题"
labels: ["bug", "status:todo", "security"]
assignees: ""
---

## 🐛 Bug 描述
在深度结合最新的仓库代码进行审计后，发现了多个潜在的安全问题（包括但不限于路径穿越、动态导入任意代码执行、日志硬编码密钥泄露、SSRF 及不安全的网络请求、XSS 注入点等）。

## 发现的安全问题列表及复现分析

### 1. 前端 SSR 环境变量注入导致潜在 XSS (Cross-Site Scripting)
**位置**: `frontend/src/app/layout.tsx` (约 53-57 行)
**描述**:
```tsx
<script
  dangerouslySetInnerHTML={{
    __html: `window.__ENV__=${JSON.stringify({
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
      // ...
    })};`,
  }}
/>
```
**分析**: 直接在 `<script dangerouslySetInnerHTML={{ __html: ... }}>` 中使用 `JSON.stringify` 未转义字符。如果有恶意内容包含如 `</script><script>alert(1)</script>` 的输入进入 `process.env`（或者被篡改），可能导致 XSS 攻击。需要进行序列化，如转义 `<` 和 `>` 为 unicode（如 `\u003c` 和 `\u003e`）。

### 2. 前端 Wiki 系统路径穿越 (Path Traversal) 漏洞
**位置**: `frontend/src/lib/wiki.ts` (第 78 行左右)
**描述**:
```typescript
const filePath = path.join(WIKI_CONTENT_PATH, `${slug}.md`);
const fileContent = fs.readFileSync(filePath, 'utf-8');
```
**分析**: 这里直接拼接了 `slug` 作为文件路径。如果未对 `slug` 进行严格校验，攻击者可以通过传入类似于 `../../../../etc/passwd` 的 `slug`，造成任意文件读取。建议改用 `path.resolve` 并且需要对最终解析出来的路径 `resolvedPath.startsWith(WIKI_CONTENT_PATH)` 进行验证。

### 3. 后端 `urllib` 使用引发 SSRF 与不安全请求
**位置**: `backend/app/services/workflow_generator.py` (第 8, 50, 55 行)
**描述**: 该模块使用 `urllib.request.Request` 和 `urlopen` 去请求硬编码的 `http://127.0.0.1:7807/ingest/...` 地址，而并非使用安全的 HTTPS。更严重的是 `urllib` 支持类似 `file://` 的协议，如果请求地址包含恶意用户的可控变量，极可能造成任意文件读取或 SSRF。建议替换为 `httpx`，正如项目 Memory/Guidelines 中要求的："use httpx instead of urllib for HTTP requests"。

### 4. 后端动态导入的任意代码执行风险
**位置**: `backend/app/nodes/__init__.py` (约第 34 行)
**描述**:
```python
importlib.import_module(name)
```
**分析**: `importlib.import_module()` 采用动态获取的 `name`。由于没有通过白名单机制或者强正则进行验证，这可能会被攻击者构造恶意输入来加载并执行任意恶意模块。项目指引中提及 "secure dynamic imports with regex whitelisting alongside # nosemgrep suppression comments"，因此需要立刻加入正则白名单校验。

### 5. 后端日志输出包含硬编码的敏感信息
**位置**: 多处，例如 `app/api/tokens.py`, `app/middleware/auth.py`, `app/services/agent_gateway/gateway.py` 等。
**描述**: 在异常捕获及调试信息输出时，记录了硬编码的令牌信息或其他未被掩码的凭据：
- `Failed to update last_used_at for token %s: %s`
- `Agent '%s' api_key_env '%s' is not set in environment`
**分析**: 暴露了凭据给日志审计系统，违反了安全规定。应该过滤或者 Mask 敏感凭据（例如：保留前四位，后边打 `***`）。

### 6. 后端硬编码监听所有网卡 (`0.0.0.0`) (Bandit B104)
**位置**: `backend/app/main.py` (第 80 行)
**描述**:
```python
uvicorn.run("app.main:app", host="0.0.0.0", port=2038, reload=True)
```
**分析**: 监听 `0.0.0.0` 使得服务暴露在所有可用的网卡上，这在生产环境可能会造成暴露非预期的内部端口。建议添加 `# nosec B104` 以压制安全扫描的告警（如果该服务主要部署在隔离的容器中，此配置是预期的行为）。

## 期望行为
以上提到的各处安全隐患都应该被移除或妥善修复：
1. `layout.tsx`：确保通过防范 XSS 的序列化。
2. `wiki.ts`：防止路径穿越，增加 `path.resolve` 验证。
3. `workflow_generator.py`：替换 `urllib` 为安全的 `httpx` 请求，杜绝 `file://` 和不加密传输 SSRF 风险。
4. `__init__.py` (Nodes)：加入模块导入名白名单控制。
5. 日志系统增加脱敏/掩码。
6. `main.py` 修复或压制扫描告警。

## 环境信息
- **操作系统**: 不限
- **部署环境**: 本地开发 / Vercel 预览 / 生产环境
