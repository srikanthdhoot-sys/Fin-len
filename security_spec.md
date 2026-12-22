# AutoLedger India — Firestore Security Specification

## 1. Data Invariants
1. **Strict Per-User Isolation (PII Protection):** Every document lives under `/users/{userId}/...` and carries `ownerId == request.auth.uid`. No user may read, list, create, update, or delete another user's backup records.
2. **Email Verification Gate:** All write operations require `request.auth.token.email_verified == true`.
3. **Master Gate Atomicity:** Subcollection records (`firms`, `customers`, `loans`, `entries`, `auditLog`) may only be created or updated when `/users/{userId}/meta/main` exists or is written atomically in the same batch (`existsAfter`).
4. **Immutable Ownership & Timestamps:** `ownerId` and `createdAt` cannot change after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Strict Schema & Bounds:** Every write enforces required + allowed keys (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), valid regex IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars), strict string length limits, and bounded arrays (`staffList.size() <= 50`).
6. **No Blanket List Access:** Every `allow list` validates both `isOwner(userId)` and `resource.data.ownerId == request.auth.uid`.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Cross-user read:** User B requests `GET /users/userA/customers/c_1` -> `PERMISSION_DENIED`.
2. **Cross-user list:** User B lists `/users/userA/loans` -> `PERMISSION_DENIED`.
3. **Owner spoofing on create:** User A writes `/users/userA/loans/l_1` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Owner reassignment on update:** User A updates `/users/userA/loans/l_1` changing `ownerId` to `"userB"` -> `PERMISSION_DENIED`.
5. **Shadow / ghost field injection:** User A adds `isAdmin: true` to `/users/userA/meta/main` -> `PERMISSION_DENIED`.
6. **Unverified email write:** User A with `email_verified: false` attempts to write `/users/userA/meta/main` -> `PERMISSION_DENIED`.
7. **Forged `createdAt` timestamp:** User A creates `/users/userA/entries/e_1` with a past client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **Mutating immutable `createdAt`:** User A updates `createdAt` on `/users/userA/entries/e_1` -> `PERMISSION_DENIED`.
9. **ID poisoning:** User A creates `/users/userA/customers/bad$id!...` or a 200-char doc ID -> `PERMISSION_DENIED`.
10. **Value poisoning (oversized string / negative amount):** User A writes `amount: -500` or a 5,000-char `note` on an entry -> `PERMISSION_DENIED`.
11. **Unbounded array abuse:** User A pushes 100 items into `staffList` on `/users/userA/meta/main` -> `PERMISSION_DENIED`.
12. **Orphan subcollection record:** User A writes `/users/userA/entries/e_1` when `/users/userA/meta/main` does not exist -> `PERMISSION_DENIED`.
