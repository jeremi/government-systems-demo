# Premises inspection policy

Casework enforces the sub-county queue, one independent reviewer, and a 14-day subject deadline. Registry Session and BReg enforce current-source disclosure and the reviewer's `registry_office` boundary.

Casework v1 approval decisions are reason-free and payload-free. They do not support a policy-defined structured checklist payload. The demo UI therefore requires the four inspection checks before it sends an approval, but the Casework server does not independently validate those four booleans or retain the optional UI remarks. A production deployment that needs auditable checklist facts should add a governed inspection record or document workflow rather than describe the browser-only check as server enforcement.
