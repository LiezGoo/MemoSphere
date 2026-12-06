# Migration Review

Migration `20261104133950_init_database` creates the reviewed initial Alaala schema, including `User` and `AuthSession`, diary records, processing revisions, beneficiaries, policies, media metadata, AI citations, wishes, and audit logs. It was applied to the empty development database after inspection. Do not run a reset or destructive migration against an existing diary database.

TiDB does not support MySQL triggers. Keep migrations compatible with TiDB and enforce finalized-entry append-only behavior through backend code; the application exposes create/read operations only for finalized entries.