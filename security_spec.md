# SkyTrack Live Security Specification

## 1. Data Invariants

1. **Owner-Only PII Isolation**: A `/users/{userId}` document contains `email` (PII). Only the verified owner (`request.auth.uid == userId`) may read (`get`) or write (`create`, `update`) their own profile document. Collection-wide `list` queries on `/users` are strictly forbidden.
2. **Master Gate Relational Integrity**: No subcollection document under `/users/{userId}/preferences`, `/users/{userId}/savedFlights`, or `/users/{userId}/savedSearches` may be read or written (`get`, `create`, `update`, `delete`) unless the parent `/users/{userId}` document exists and its `uid` equals `request.auth.uid`.
3. **Immutable Identity & Timestamps**: `uid`, `userId`, `icao24`, and `createdAt` cannot be modified after creation. `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **Strict Key & Size Enforcement**: Every entity uses strict `keys().hasAll(...) && keys().hasOnly(...)` on write, `affectedKeys().hasOnly(...)` on update, `isValidId(...)` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars) on path variables, and bounded `.size()` checks on every string.
5. **Verified Email Requirement**: All authenticated write operations require `request.auth.token.email_verified == true`.
6. **Zero Client Query Trust**: Subcollection `list` rules (`/users/{userId}/savedFlights` and `/users/{userId}/savedSearches`) explicitly validate `request.auth.uid == userId && resource.data.userId == request.auth.uid` without `get()` or `exists()` calls.

## 2. The "Dirty Dozen" Attack Payloads

1. **Identity Spoofing on User Create**: User `attacker_uid` attempts `create` on `/users/victim_uid` or sets `uid: "victim_uid"`. -> Must return `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts `create` on `/users/{uid}`. -> Must return `PERMISSION_DENIED`.
3. **Shadow / Privilege Escalation Field (Ghost Field)**: Owner includes `"isAdmin": true` or `"role": "admin"` on `/users/{uid}` create/update. -> Must return `PERMISSION_DENIED`.
4. **Cross-User PII Read**: Signed-in user `alice` attempts `get` on `/users/bob` or `list` on `/users`. -> Must return `PERMISSION_DENIED`.
5. **Orphaned Subcollection Write (Bypassing Master Gate)**: User attempts to create `/users/{uid}/savedFlights/449683` when `/users/{uid}` parent profile does not exist. -> Must return `PERMISSION_DENIED`.
6. **Document ID Poisoning**: User attempts to write `/users/{uid}/savedFlights/<1.5KB-junk-string>` or ID with `$` / spaces. -> Must return `PERMISSION_DENIED`.
7. **Server Timestamp Forgery**: User submits a client-supplied past/future timestamp for `createdAt` or `updatedAt` instead of `request.time`. -> Must return `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: User attempts to update `icao24` or `createdAt` or `userId` on an existing `savedFlights` document. -> Must return `PERMISSION_DENIED`.
9. **Enum & Range Violation on Preferences**: User writes `altitudeUnit: "miles"` or `refreshIntervalSec: 1` (below min 5) or `defaultLat: 200` on `/users/{uid}/preferences/default`. -> Must return `PERMISSION_DENIED`.
10. **Value Poisoning / Oversized Notes**: User writes a 10,000-character string to `savedFlights.notes` (limit 500) or `savedSearches.filtersJson` (limit 2000). -> Must return `PERMISSION_DENIED`.
11. **Arbitrary Preference Document ID**: User attempts to create `/users/{uid}/preferences/custom_id` instead of `default`. -> Must return `PERMISSION_DENIED`.
12. **Unauthorized Collection List**: User `alice` attempts `list` on `/users/bob/savedFlights` or `/users/bob/savedSearches`. -> Must return `PERMISSION_DENIED`.
