# StudySolo Security Vulnerability Report

Based on the latest code audit, the following potential security vulnerabilities have been identified in the current codebase.

## High Severity (H)

### H-1: Token Leak in Login Response Body
- **Location:** `backend/app/api/auth/login.py` (and `sync-session` routes)
- **Description:** The `access_token` and `refresh_token` are returned in the JSON response body alongside the `HttpOnly` cookies.
- **Impact:** Returning tokens in the JSON response body exposes them to Cross-Site Scripting (XSS) attacks, where malicious JavaScript can read the response. It also increases the risk of tokens being logged or cached in browser development tools.
- **Remediation:** Remove the tokens from the JSON response body. They should exclusively be transmitted via `HttpOnly` cookies.

### H-2: Unsanitized Exception Details Exposed to Client
- **Location:** `backend/app/api/workflow/execute.py`, `backend/app/api/knowledge.py`, `backend/app/api/admin_diagnostics.py`, etc.
- **Description:** Exception error strings (`str(exc)`) are returned directly to the client in `HTTPException` details or SSE streams.
- **Impact:** May leak internal system states, database schema details, internal paths, or third-party API error messages, which aids attackers in reconnaissance.
- **Remediation:** Return generic, safe error messages to the client (e.g., "Internal Server Error"). The full `str(exc)` should only be recorded via `logger.error` or `logger.exception` for internal debugging.

## Medium Severity (M)

### M-1: Insecure CORS Configuration
- **Location:** `backend/app/middleware/security.py`
- **Description:** The CORS configuration uses `allow_methods=["*"]` and `allow_headers=["*"]`.
- **Impact:** While the `Origin` is restricted, allowing all methods and headers is overly permissive and may allow unexpected preflight requests to succeed (e.g. non-standard methods like `PATCH` or `DELETE` if not explicitly handled).
- **Remediation:** Restrict allowed methods to `["GET", "POST", "PUT", "DELETE", "OPTIONS"]` and allowed headers to `["Content-Type", "Authorization", "Cookie"]` (or the specific headers actually required).

### M-2: Missing MIME Type Validation for File Uploads
- **Location:** `backend/app/api/knowledge.py`, `backend/app/api/community_nodes.py`
- **Description:** File uploads only validate the file extension via string manipulation (`file.filename.rsplit(".", 1)[-1]`).
- **Impact:** Attackers can bypass extension checks by renaming malicious files (e.g., executing arbitrary scripts if the storage layer misinterprets them).
- **Remediation:** Implement magic bytes validation using a library like `python-magic` to ensure the file contents match the expected MIME type, regardless of the extension.

### M-3: Unvalidated X-Forwarded-For Trust Chain
- **Location:** `backend/app/api/auth/_helpers.py` (`resolve_client_ip`)
- **Description:** The IP address is parsed directly from the first value of the `X-Forwarded-For` header.
- **Impact:** Attackers can spoof their IP address by injecting a malicious `X-Forwarded-For` header, bypassing IP-based rate limiting (e.g., during registration or password resets).
- **Remediation:** Only trust proxy headers from known upstream proxies (like Nginx). Ensure the proxy strips incoming `X-Forwarded-For` headers from the outside or use `request.client.host` along with a single trusted header like `X-Real-IP`.

### M-4: Missing Rate Limiting on Redemption Codes
- **Location:** `backend/app/api/discounts.py` (`/redeem` endpoint)
- **Description:** There is no rate limit enforced when a user attempts to redeem a discount code.
- **Impact:** Attackers can perform brute-force attacks to guess valid redemption codes, potentially upgrading their subscription tier illicitly.
- **Remediation:** Implement rate limiting (similar to `is_rate_limited` used in auth routes) per user ID and per IP address.

### M-5: Potential SSRF via WeasyPrint PDF Generation
- **Location:** `backend/app/services/file_converter.py` (`export_pdf`)
- **Description:** Markdown is converted to HTML and injected into a template, which is then parsed by `weasyprint.HTML(string=...).write_pdf()`.
- **Impact:** If an attacker can manipulate the exported markdown content to include malicious HTML (e.g., `<link href="file:///etc/passwd">`), WeasyPrint may attempt to load local files or make arbitrary external requests (SSRF).
- **Remediation:** Sanitize the generated HTML using a library like `bleach` or `DOMPurify` before passing it to WeasyPrint, and restrict WeasyPrint's url_fetcher to prevent loading local system files or external resources.
