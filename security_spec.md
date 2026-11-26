# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. Every document in `/analysisRecords/{recordId}` must belong to a verified Google-authenticated user (`request.auth.uid`) matching immutable `ownerId`.
2. Document `id` must match path `{recordId}`, conform to `^[a-zA-Z0-9_\-]+$`, and never exceed 128 characters.
3. No unauthenticated or unverified (`email_verified != true`) reads, list queries, writes, or deletes are permitted anywhere.
4. No PII (`email`, `phone`, `address`) is stored in `/analysisRecords/{recordId}`; only opaque `ownerId` (`uid`) is persisted.
5. `createdAt` and `updatedAt` must equal server `request.time` on creation; `createdAt`, `id`, and `ownerId` are immutable across updates.
6. All strings, lists (`importantTokens` <= 50, `timestamps` <= 100), and numeric scores are strictly type- and size-bounded to prevent resource exhaustion or shadow-field injection.
7. List queries must evaluate `resource.data.ownerId == request.auth.uid` server-side in Firestore Rules (never relying on client-only filtering).

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail with `PERMISSION_DENIED`)
1. **Unauthenticated Read/List**: `GET /analysisRecords` without auth token -> Denied.
2. **Unverified Email Write**: `CREATE /analysisRecords/rec-1` with `email_verified: false` -> Denied.
3. **Cross-Tenant Identity Spoofing**: User A creates `/analysisRecords/rec-2` with `ownerId: "user-B-uid"` -> Denied.
4. **Shadow / Ghost Field Injection**: User A creates `/analysisRecords/rec-3` including unexpected `isAdmin: true` or `verifiedFactCheck: true` -> Denied by `keys().hasOnly(...)`.
5. **Path-ID Mismatch**: `CREATE /analysisRecords/rec-4` with `id: "rec-999"` -> Denied.
6. **1.5KB Junk Document ID Poisoning**: `CREATE /analysisRecords/${"a".repeat(1500)}` -> Denied by `isValidId()`.
7. **Forged Client Timestamp**: `CREATE /analysisRecords/rec-5` setting `createdAt` to 2020-01-01 instead of `request.time` -> Denied.
8. **Cross-Tenant List Scraping**: User A queries `/analysisRecords` without `where('ownerId', '==', auth.uid)` -> Denied by `allow list`.
9. **Immutable Owner Reassignment**: User A updates `rec-1` to change `ownerId` to User B -> Denied.
10. **Immutable CreatedAt Tampering**: User A updates `rec-1` and mutates `createdAt` -> Denied.
11. **Unbounded Array / String Poisoning**: User A submits `excerpt` > 20,000 chars or `importantTokens` array with 100 items -> Denied by `.size()` bounds.
12. **Type Poisoning on Update**: User A sends `confidence: "high"` (string instead of number) during classification update -> Denied by `isValidAnalysisRecord()`.
