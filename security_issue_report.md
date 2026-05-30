# Security Vulnerability Report: IP Spoofing via X-Forwarded-For Header

## Description

The backend application contains a critical vulnerability regarding the resolution of client IP addresses. It currently trusts the `X-Forwarded-For` HTTP header blindly in order to determine the client's actual IP address.

This behavior allows an attacker to trivially spoof their IP address by supplying an arbitrary value in the `X-Forwarded-For` header.

## Affected Components

1.  **Rate Limiting Bypass (`backend/app/api/auth/_helpers.py:resolve_client_ip`)**
    The authentication and registration endpoints rely on the `resolve_client_ip` function to enforce IP-based rate limiting. By spoofing the IP address on each request, an attacker can entirely bypass the rate limiting mechanism, potentially allowing for unbounded credential stuffing or registration spam.

2.  **Audit Logs Falsification (`backend/app/services/audit_logger.py:get_client_info`)**
    The administration interface records audit logs for security and tracking purposes. The `get_client_info` function determines the `ip_address` using the same flawed logic. An attacker with administrative access, or during login attempts, can spoof their IP address, thereby rendering the audit logs unreliable and impeding forensic investigations.

## Root Cause

The vulnerability stems from manually reading and parsing the `x-forwarded-for` header in application code:

```python
# backend/app/services/audit_logger.py
def get_client_info(request: Request) -> tuple[str | None, str | None]:
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        ip_address = forwarded_for.split(",")[0].strip()
    else:
        ...
```

And similarly in `backend/app/api/auth/_helpers.py`.

In production environments, FastAPI/Uvicorn should be run behind a reverse proxy (e.g., Nginx, Traefik, or AWS ALB) and configured with `--proxy-headers` and `forwarded_allow_ips` settings. This delegates the responsibility of securely stripping untrusted headers and establishing the correct client IP to Uvicorn's `ProxyHeadersMiddleware`. When configured properly, the correct, verified IP address is automatically exposed via `request.client.host`. Manually querying the headers bypasses this secure middleware logic.

## Remediation

Remove all manual parsing of the `X-Forwarded-For` header. Rely exclusively on `request.client.host` to resolve the client IP address.

1.  **Update `backend/app/api/auth/_helpers.py`**:
    ```python
    def resolve_client_ip(request: Request) -> str:
        """Resolve the originating client IP."""
        return request.client.host if request.client else "unknown"
    ```

2.  **Update `backend/app/services/audit_logger.py`**:
    ```python
    def get_client_info(request: Request) -> tuple[str | None, str | None]:
        """Extract client IP address and user-agent from a FastAPI Request."""
        ip_address = request.client.host if request.client else None
        user_agent = request.headers.get("user-agent")
        return ip_address, user_agent
    ```

Note: To ensure the application correctly tracks client IPs in production environments after this fix, the application deployment must configure Uvicorn with `--proxy-headers` and appropriately secure the reverse proxy.
