# Workspace & GitHub Sync Rules

1. **Always Sync Root & GitHub Folder:** Keep the workspace root (`D:\Personal\AntiGravity\My Task List\`) and the nested GitHub repository (`D:\Personal\AntiGravity\My Task List\My Task List\`) synchronized with identical file hashes for all app files.
2. **Auto-Commit & Push Updates:** After verifying any code or documentation changes, automatically stage, commit, and push to `origin main` inside `My Task List/` without waiting for an extra push prompt.
   - If Windows Schannel fails with `SEC_E_UNTRUSTED_ROOT`, push using Git's OpenSSL backend:
     ```powershell
     git -C "My Task List" -c http.sslBackend=openssl push origin main
     ```
