---
name: 🐛 Bug 报告
about: 报告一个代码缺陷或异常行为
title: "[Bug] 仓库代码存在多处潜在的安全漏洞"
labels: ["bug", "status:todo", "security"]
assignees: ""
---

## 🐛 Bug 描述
在最新仓库代码中，通过结合 Bandit 与 Semgrep 自动化安全扫描，发现后端 FastAPI 服务中存在多处潜在的安全问题，涉及硬编码绑定所有网络接口、不安全的通信协议及模块加载，以及可能导致敏感信息泄露的日志记录。

## 复现步骤
运行 Semgrep 与 Bandit 扫描后端代码：
1. `cd backend`
2. `pip install bandit semgrep`
3. `bandit -r . -f json -o bandit-report.json`
4. `semgrep --config auto . -o semgrep-report.json --json`

## 期望行为
根据安全最佳实践：
1. 本地开发服务器绑定时不应过度暴露接口（0.0.0.0）。
2. 网络请求应使用 `httpx` 代替 `urllib`，并避免动态变量控制 URL。
3. 动态加载模块 (`importlib.import_module`) 需引入严格的正则白名单和 `# nosemgrep` 抑制注释。
4. 日志记录不应记录动态的、可能包含敏感信息的变量（如 cookies, token, 异常详情, api_key 等）。

## 实际行为
发现以下具体漏洞：

1. **绑定到所有网络接口 (Medium)**
   - 文件: `app/main.py` (第80行左右)
   - 问题: `uvicorn.run("app.main:app", host="0.0.0.0", port=2038, reload=True)` 使得服务在所有接口暴露。
2. **敏感信息写入日志 (Medium)**
   - 文件: `app/api/tokens.py`, `app/middleware/auth.py`, `app/services/agent_gateway/gateway.py`, `app/services/api_token_service.py`, `app/utils/token_counter.py`
   - 问题: `logger.debug` 和 `logger.warning` 打印了 `request.cookies`, `exc`, `api_key_env` 等动态变量，导致潜在的凭证或敏感状态泄露。
3. **明文传输及动态 URL 潜在 SSRF/LFI (Medium/Low)**
   - 文件: `app/services/workflow_generator.py`
   - 问题: 使用 `urllib.request.urlopen` 和明文 `http://` 传输调试日志，并存在动态参数被利用风险。应替换为 `httpx`。
4. **不安全的动态模块导入 (Medium)**
   - 文件: `app/nodes/__init__.py` (第34行左右)
   - 问题: 使用 `importlib.import_module(name)` 直接导入不受信任的模块名，存在代码执行漏洞，应添加正则白名单校验。

## 截图/日志
Semgrep 与 Bandit 输出的安全警告包含：
- `Possible binding to all interfaces.`
- `Detected a python logger call with a potential hardcoded secret...`
- `Untrusted user input in importlib.import_module() function...`
- `Detected a dynamic value being used with urllib...`

## 环境信息
- **部署环境**: 本地开发环境 / CI 验证环节

## 附加信息
根据仓库规范，安全扫描要求 HTTP 请求使用 `httpx` 代替 `urllib`，并使用正则表达式加 `# nosemgrep` 来处理白名单模块加载，同时确保日志输出不带有不可预见的敏感变量。
