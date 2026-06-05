# Backend Security Issues Report

After analyzing the latest codebase and running `semgrep` and `bandit` scans, several potential security issues have been identified:

## 1. IP Spoofing via `X-Forwarded-For` header
- **Files**: `backend/app/services/audit_logger.py` (`get_client_info`), `backend/app/api/auth/_helpers.py` (`resolve_client_ip`).
- **Issue**: The application explicitly parses the `X-Forwarded-For` HTTP header to determine the client IP address. Since this header can be easily manipulated by users, this introduces a risk of IP spoofing, which could be used to bypass rate limits or obscure the real origin of requests.
- **Remediation**: Remove manual parsing of `X-Forwarded-For` and rely on `request.client.host`. Standard ASGI proxy header middleware (such as Uvicorn's `--proxy-headers` flag) should be configured at the server level to handle forwarded IPs safely.

## 2. Unsafe URL Fetching (CWE-22 / CWE-605)
- **Files**: `backend/app/services/workflow_generator.py`
- **Issue**: The code uses `urllib.request.urlopen` with a dynamic request object (`Request(...)`) using the `http://` scheme (insecure transport). Furthermore, `urllib` can potentially be coerced into using schemes like `file://`, leading to arbitrary local file reads. Bandit reported this as B310, and Semgrep also flagged the insecure transport and dynamic `urllib` usage.
- **Remediation**: Replace `urllib.request.urlopen` with the `httpx` library (e.g., `httpx.post`). Use HTTPS for all connections if external, or secure the internal requests explicitly. Ensure that dynamic URL segments are properly validated.

## 3. Potential Credential Leaks in Logging
- **Files**:
  - `backend/app/api/tokens.py` (line 61)
  - `backend/app/middleware/auth.py` (lines 110, 123)
  - `backend/app/services/agent_gateway/gateway.py` (lines 230-234)
  - `backend/app/services/api_token_service.py` (line 202)
  - `backend/app/utils/token_counter.py` (line 24)
- **Issue**: Standard `logger` calls incorporate dynamic variables (like token IDs, cookies, environment variable keys, or exceptions) which may inadvertently contain sensitive information. For example, `list(request.cookies.keys())` or printing exact token components can expose secrets in plain text logs, violating security policies. Semgrep flagged these as `python-logger-credential-disclosure`.
- **Remediation**: Avoid logging sensitive dynamic variables. Redact sensitive values before logging, or use generic error messages.

## 4. Arbitrary Code Execution via Dynamic Import
- **Files**: `backend/app/nodes/__init__.py` (line 34)
- **Issue**: The code uses `importlib.import_module(name)` where `name` may contain untrusted or dynamically resolved inputs. This could allow an attacker to load and execute arbitrary Python modules if the input path can be manipulated. Semgrep flagged this as `non-literal-import`.
- **Remediation**: Restrict the imported modules using a strict regex whitelist (e.g., matching expected module structures like `^app\.nodes\.[a-zA-Z0-9_]+\.node$`). Add a `# nosemgrep` comment to suppress the false positive after whitelisting.

## 5. Hardcoded Binding to All Interfaces
- **Files**: `backend/app/main.py` (line 80)
- **Issue**: Development/run scripts contain `uvicorn.run("app.main:app", host="0.0.0.0", port=2038, ...)`. Binding to `0.0.0.0` exposes the application to all network interfaces, which can be risky if deployed without proper network isolation (such as a reverse proxy). Bandit flagged this as B104.
- **Remediation**: Unless explicitly needed (like in a Docker container with port mapping), restrict the binding to loopback (`host="127.0.0.1"`) as documented in the `README.md` deployment guidelines.

Please review these findings and consider implementing the suggested remediations to improve the backend security posture.
