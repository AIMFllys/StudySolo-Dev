---
name: 🐛 Bug 报告
about: 报告一个代码缺陷或异常行为
title: "[Bug] 多个严重安全问题：SSRF、ReDoS、路径遍历与 IP 伪造"
labels: ["bug", "status:todo", "security"]
assignees: ""
---

## 🐛 Bug 描述
我们在对最新的代码库进行安全审查时，发现了以下几个严重的安全隐患：
1. **SSRF 与安全扫描规避 (后端)**: `backend/app/services/workflow_generator.py` 中使用了 `urllib.request.urlopen` 来进行网络请求，违反了自动安全扫描 (Semgrep/Bandit) 要求使用 `httpx` 的规定。
2. **ReDoS 正则表达式拒绝服务 (前端)**: `frontend/src/features/workflow/utils/parse-plan-xml.ts` 中的 `extractBetweenTags` 函数动态构建了正则表达式 `new RegExp(<${tag}[^>]*>([\\s\\S]*?)</${tag}>, 'i')`。如果攻击者可控 `tag` 变量，可能会造成拒绝服务攻击。
3. **路径遍历漏洞 (前端/Wiki)**: `frontend/src/lib/wiki.ts` 的 `getDocContent` 函数中使用 `path.join(WIKI_CONTENT_PATH, ${slug}.md)` 读取 Markdown 文件时，没有对 `slug` 进行严格校验。如果传入包含 `../` 的恶意路径，会导致任意文件读取。
4. **IP 伪造与限流绕过 (后端)**: `backend/app/services/audit_logger.py` 手动解析了 `X-Forwarded-For` 请求头来获取客户端 IP (`request.headers.get("x-forwarded-for")`)。这容易被客户端通过伪造请求头来进行 IP 伪造，从而绕过限流和审计记录。

## 复现步骤

### 1. SSRF / urllib (后端)
1. 检视 `backend/app/services/workflow_generator.py` 文件，找到 `urlopen(req, timeout=0.2)` 调用。

### 2. ReDoS (前端)
1. 检视 `frontend/src/features/workflow/utils/parse-plan-xml.ts` 文件。
2. 观察 `extractBetweenTags` 中的动态正则表达式 `new RegExp(<${tag}[^>]*>([\\s\\S]*?)</${tag}>, 'i')`。

### 3. 路径遍历 (前端)
1. 检视 `frontend/src/lib/wiki.ts` 中的 `getDocContent(slug: string)` 函数。
2. 发现没有防御 `slug` 包含 `../` 的逻辑，直接使用了 `fs.readFileSync(path.join(WIKI_CONTENT_PATH, ${slug}.md), 'utf-8')`。

### 4. IP 伪造 (后端)
1. 检视 `backend/app/services/audit_logger.py` 中的 `get_client_info` 函数。
2. 发现它优先从 `x-forwarded-for` 头提取 IP，而不是使用框架安全的 `request.client.host` 或信任代理中间件配置。

## 期望行为
1. **后端网络请求**：应统一使用 `httpx`，以符合项目的安全规定和扫描要求。
2. **前端正则**：应避免基于动态未经验证的用户输入构建正则表达式，或改用严格的 XML/DOM 解析器代替容易受到 ReDoS 攻击的正则提取。
3. **前端 Wiki 路径**：在读取文件前，必须使用 `path.resolve` 规范化路径，并验证解析后的路径确实位于预期的 `WIKI_CONTENT_PATH` 基础目录内。
4. **后端 IP 解析**：停止手动解析 `X-Forwarded-For`。应依靠 ASGI 服务器 (如 Uvicorn 配合 `--proxy-headers`) 或受信任的代理头中间件来正确处理客户端 IP，直接从 `request.client.host` 读取。

## 实际行为
系统目前使用不安全的 API、存在输入验证缺陷，并且存在逻辑漏洞，容易导致系统被攻击。

## 截图/日志
无

## 环境信息
- **部署环境**: [所有环境]
- **影响范围**: [前端、后端]

## 附加信息
这是结合项目历史内存与代码静态分析得到的综合性安全问题报告，建议尽快安排修复。
