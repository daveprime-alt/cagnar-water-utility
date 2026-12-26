# OWASP Security Review Summary

Review date: 2026-12-22

## Findings and remediations

| # | Severity | File | Lines | Vulnerability | Confidence | Status |
|---|----------|------|-------|---------------|------------|--------|
| 1 |  HIGH | backend/src/controllers/authController.js; backend/src/controllers/adminUserController.js | 29-40, 54-60, 100-105 | Predictable phone-number temporary passwords | 10/10 | Accepted product risk for initial provisioning |
| 2 |  MEDIUM | backend/src/controllers/webhookController.js; backend/src/routes/mpesaRoutes.js | 20-61, 112-150, route 6 | Unauthenticated M-Pesa callbacks | 8/10 | Remediated |
| 3 |  MEDIUM | backend/src/middleware/authGuard.js; backend/src/utils/auth.js | 24-39, 4-18 | Existing JWTs survive password changes and resets | 9/10 | Remediated |
| 4 |  MEDIUM | backend/package.json; backend/src/utils/customerImport.js | 40, 1, 42-60 | Vulnerable spreadsheet parser dependency | 8/10 | Remediated |

## Remediation details

1. Password resets use cryptographically random temporary credentials. By product decision, initial account creation and phone correction instead use the phone number exactly as entered; the credential is shown once to the admin and must be changed at first sign-in. This remains a predictable temporary credential and should only be shared through a verified channel.
2. M-Pesa callbacks require `MPESA_CALLBACK_SECRET` through a timing-safe constant-time check. Payment initiation adds the callback secret to the Daraja callback URL.
3. Password changes and resets increment `passwordVersion`. Login tokens include that version and authenticated requests verify it against the current user record.
4. The `xlsx` runtime dependency was removed and spreadsheet imports now use `exceljs`. Spreadsheet upload support is restricted to `.xlsx` and `.xlsm`.

## Configuration required

- Set `MPESA_CALLBACK_SECRET` to a strong random value in the backend environment.
- Set the same secret in `MPESA_CALLBACK_URL` handling by using the configured value in payment initiation.
- Apply the Prisma migration `20261222000000_password_security`.

## Validation

- Prisma client generated successfully.
- Backend test suite: 87 tests passed.
