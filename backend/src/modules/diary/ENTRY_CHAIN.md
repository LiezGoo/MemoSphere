# Finalized diary entry chain

Diary rows remain the editable working copy used by the existing create, edit, archive, restore, favorite, and soft-delete API. Each successful create also writes a separate immutable snapshot to `finalized_diary_entries` in the same database transaction. Subsequent edits and soft deletes affect only the working copy; they do not rewrite or remove the snapshot.

The v1 hash input is UTF-8 JSON for a fixed-order array:

`[1, id, ownerId, sequence, entryType, content, createdAtUtcIso, previousHash]`

The snapshot's `content` is itself a fixed-order JSON array containing title, category, original content, transcript, input method, and associated photo identifiers. SHA-256 of that canonical representation is the current hash. The genesis hash is 64 zeroes. The owner row stores a trusted sequence count and chain head, allowing verification to detect removal of even the last row.

Appends lock the owner's row with `SELECT ... FOR UPDATE`, then insert the snapshot and update the checkpoint in one Prisma transaction. Unique owner/sequence keys protect ordering. Database triggers reject snapshot updates and deletes. The verification route is `GET /api/diary/entries/chain/verify`; normal owner authentication determines which chain is checked.

Entries created before this migration are not backfilled: their mutable working rows do not provide a reliable immutable baseline. Existing diary functionality is preserved, and new creates begin each owner's v1 chain from genesis. A hash chain detects changes relative to its checkpoint; anyone able to rewrite both the chain table and the owner checkpoint can recompute both. Stronger protection against database administrators requires an independently stored or signed checkpoint.
