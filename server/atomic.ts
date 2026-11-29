import { createHash } from "node:crypto";
import { getDb, isAdminDb } from "./firebase.js";
import logger from "./logger.js";
import { stripUndefinedDeep } from "./clean.js";
import { secretFingerprint } from "./crypto.js";
import { invalidateCollectionCache, invalidateDocCache } from "./fs.js";
import type { Transaction as AdminTransaction } from "firebase-admin/firestore";
import type { Transaction as ClientTransaction } from "firebase/firestore";

export type AtomicCreateResult = "created" | "exists" | "unavailable";

export async function createDocIfAbsent(collectionName: string, id: string, data: Record<string, any>): Promise<AtomicCreateResult> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    const clean = stripUndefinedDeep(data);
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<AtomicCreateResult> => {
        const ref = db.collection(collectionName).doc(id);
        const existing = await tx.get(ref);
        if (existing.exists) return "exists";
        tx.create(ref, clean);
        return "created";
      });
      if (result === "created") {
        invalidateDocCache(collectionName, id);
        invalidateCollectionCache(collectionName);
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<AtomicCreateResult> => {
      const ref = doc(db, collectionName, id);
      const existing = await tx.get(ref);
      if (existing.exists()) return "exists";
      tx.set(ref, clean);
      return "created";
    });
    if (result === "created") {
      invalidateDocCache(collectionName, id);
      invalidateCollectionCache(collectionName);
    }
    return result;
  } catch (err) {
    logger.error({ err, collectionName, id }, "Atomic create failed");
    return "unavailable";
  }
}

export type UnitUserCreateResult = "created" | "exists" | "unit-missing" | "unavailable";

export async function createUserIfUnitExists(userId: string, unitId: string, data: Record<string, any>): Promise<UnitUserCreateResult> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: AdminTransaction): Promise<UnitUserCreateResult> => {
        const unitRef = db.collection("units").doc(unitId);
        const userRef = db.collection("users").doc(userId);
        const unit = await tx.get(unitRef);
        if (!unit.exists) return "unit-missing";
        const existing = await tx.get(userRef);
        if (existing.exists) return "exists";
        tx.create(userRef, stripUndefinedDeep({ ...data, linkedStaffCounted: true }));
        const { FieldValue } = await import("firebase-admin/firestore");
        tx.update(unitRef, { linkedStaffCount: FieldValue.increment(1) });
        return "created";
      });
      if (result === "created") {
        invalidateDocCache("users", userId);
        invalidateCollectionCache("users");
        invalidateDocCache("units", unitId);
        invalidateCollectionCache("units");
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: ClientTransaction): Promise<UnitUserCreateResult> => {
      const unitRef = doc(db, "units", unitId);
      const userRef = doc(db, "users", userId);
      const unit = await tx.get(unitRef);
      if (!unit.exists()) return "unit-missing";
      const existing = await tx.get(userRef);
      if (existing.exists()) return "exists";
      tx.set(userRef, stripUndefinedDeep({ ...data, linkedStaffCounted: true }));
      const { increment } = await import("firebase/firestore");
      tx.update(unitRef, { linkedStaffCount: increment(1) });
      return "created";
    });
    if (result === "created") {
      invalidateDocCache("users", userId);
      invalidateCollectionCache("users");
      invalidateDocCache("units", unitId);
      invalidateCollectionCache("units");
    }
    return result;
  } catch (err) {
    logger.error({ err, userId, unitId }, "Atomic user creation failed");
    return "unavailable";
  }
}

export type UnitDeleteResult = "deleted" | "missing" | "has-users" | "unavailable";

function unitDocumentId(unitId: string): string {
  const code = unitId.replace(/^unit-/i, "").toLowerCase();
  return `unit-${code}`;
}

export async function deleteUnitIfUnlinked(unitId: string): Promise<UnitDeleteResult> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    const rawId = unitId.replace(/^unit-/i, "");
    const identities = [unitId, rawId, rawId.toUpperCase(), rawId.toLowerCase()];
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<UnitDeleteResult> => {
        const unitRef = db.collection("units").doc(unitId);
        const unit = await tx.get(unitRef);
        if (!unit.exists) return "missing";
        if (((unit.data() || {}).linkedStaffCount ?? 0) > 0) return "has-users";
        for (const identity of identities) {
          const users = await tx.get(db.collection("users").where("unitId", "==", identity).limit(1));
          if (!users.empty) return "has-users";
        }
        tx.delete(unitRef);
        return "deleted";
      });
      if (result === "deleted") {
        invalidateDocCache("units", unitId);
        invalidateCollectionCache("units");
      }
      return result;
    }
    const { collection, doc, getDocs, limit, query, runTransaction, where } = await import("firebase/firestore");
    // The client SDK's Transaction.get accepts only DocumentReference values
    // (firebase ^12.18.0; a Query throws INVALID_ARGUMENT), so the linked-staff
    // query runs outside the transaction. The in-transaction marker read below
    // closes the create-after-query race; the query still protects legacy staff
    // whose unit has no marker yet.
    for (const identity of identities) {
      const users = await getDocs(query(collection(db, "users"), where("unitId", "==", identity), limit(1)));
      if (!users.empty) return "has-users";
    }
    const result = await runTransaction(db, async (tx: any): Promise<UnitDeleteResult> => {
      const unitRef = doc(db, "units", unitId);
      const unit = await tx.get(unitRef);
      if (!unit.exists()) return "missing";
      if (((unit.data() || {}).linkedStaffCount ?? 0) > 0) return "has-users";
      tx.delete(unitRef);
      return "deleted";
    });
    if (result === "deleted") {
      invalidateDocCache("units", unitId);
      invalidateCollectionCache("units");
    }
    return result;
  } catch (err) {
    logger.error({ err, unitId }, "Atomic unit deletion failed");
    return "unavailable";
  }
}

export type UserDeleteAtomicResult = "deleted" | "not-found" | "forbidden" | "unavailable";

/** Delete a staff doc and release its counted unit link in the same transaction. */
export async function deleteUserAtomically(
  userId: string,
  authorize: (target: Record<string, unknown>) => boolean = () => true
): Promise<UserDeleteAtomicResult> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    let linkedUnitId: string | null = null;
    const result = isAdminDb(db)
      ? await (async () => {
          const { FieldValue } = await import("firebase-admin/firestore");
          return db.runTransaction(async (tx: AdminTransaction): Promise<UserDeleteAtomicResult> => {
            const userRef = db.collection("users").doc(userId);
            const user = await tx.get(userRef);
            if (!user.exists) return "not-found";
            const data = user.data() || {};
            if (!authorize(data)) return "forbidden";
            const unitRef = typeof data.unitId === "string" && data.linkedStaffCounted === true
              ? db.collection("units").doc(unitDocumentId(data.unitId))
              : null;
            if (unitRef) {
              linkedUnitId = unitDocumentId(data.unitId);
            }
            const unit = unitRef ? await tx.get(unitRef) : null;
            tx.delete(userRef);
            if (unitRef && unit?.exists) tx.update(unitRef, { linkedStaffCount: FieldValue.increment(-1) });
            return "deleted";
          });
        })()
      : await (async () => {
          const { doc, increment, runTransaction } = await import("firebase/firestore");
          return runTransaction(db, async (tx: ClientTransaction): Promise<UserDeleteAtomicResult> => {
            const userRef = doc(db, "users", userId);
            const user = await tx.get(userRef);
            if (!user.exists()) return "not-found";
            const data = user.data() || {};
            if (!authorize(data)) return "forbidden";
            const unitRef = typeof data.unitId === "string" && data.linkedStaffCounted === true
              ? doc(db, "units", unitDocumentId(data.unitId))
              : null;
            if (unitRef) {
              linkedUnitId = unitDocumentId(data.unitId);
            }
            const unit = unitRef ? await tx.get(unitRef) : null;
            tx.delete(userRef);
            if (unitRef && unit?.exists()) tx.update(unitRef, { linkedStaffCount: increment(-1) });
            return "deleted";
          });
        })();
    if (result === "deleted") {
      invalidateDocCache("users", userId);
      invalidateCollectionCache("users");
      if (linkedUnitId) {
        invalidateDocCache("units", linkedUnitId);
        invalidateCollectionCache("units");
      }
    }
    return result;
  } catch (err) {
    logger.error({ err, userId }, "Atomic user deletion failed");
    return "unavailable";
  }
}


export async function getFreshDoc(collectionName: string, id: string): Promise<any | null> {
  const db = getDb();
  if (!db) return null;
  try {
    if (isAdminDb(db)) {
      const snap = await db.collection(collectionName).doc(id).get();
      return snap.exists ? { id: snap.id, ...snap.data() } : null;
    }
    const { doc, getDocFromServer } = await import("firebase/firestore");
    const snap = await getDocFromServer(doc(db, collectionName, id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (err) {
    logger.error({ err, collectionName, id }, "Fresh Firestore doc read failed");
    return null;
  }
}

export type FreshDocResult =
  | { status: "found"; doc: any }
  | { status: "missing" }
  | { status: "error" };

/**
 * ARC-L04 fix: `getFreshDoc` collapses three different outcomes (missing doc,
 * database unavailable, read error) into a single `null`, so callers like the
 * roster validator report "agent is not an active staff account" when the
 * real problem is a database outage. Callers that need to distinguish these
 * cases should prefer this discriminated-union variant.
 */
export async function getFreshDocResult(collectionName: string, id: string): Promise<FreshDocResult> {
  const db = getDb();
  if (!db) return { status: "error" };
  try {
    if (isAdminDb(db)) {
      const snap = await db.collection(collectionName).doc(id).get();
      return snap.exists ? { status: "found", doc: { id: snap.id, ...snap.data() } } : { status: "missing" };
    }
    const { doc, getDocFromServer } = await import("firebase/firestore");
    const snap = await getDocFromServer(doc(db, collectionName, id));
    return snap.exists() ? { status: "found", doc: { id: snap.id, ...snap.data() } } : { status: "missing" };
  } catch (err) {
    logger.error({ err, collectionName, id }, "Fresh Firestore doc read failed");
    return { status: "error" };
  }
}

export type RosterAppendResult = "created" | "limit" | "duplicate-agent" | "duplicate-post-id" | "unavailable";

export async function appendRosterPostAtomic(collectionName: string, date: string, unitId: string, post: Record<string, any>, maxPosts: number): Promise<RosterAppendResult> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<RosterAppendResult> => {
        const ref = db.collection(collectionName).doc(date);
        const snap = await tx.get(ref);
        const existing = snap.exists ? snap.data() : null;
        const posts: any[] = Array.isArray(existing?.posts) ? existing.posts : [];
        if (post.id && posts.some((existingPost) => existingPost?.id === post.id)) return "duplicate-post-id";
        if (posts.length >= maxPosts) return "limit";
        const existingAgents = new Set(posts.flatMap((p: any) => Array.isArray(p.personnel) ? p.personnel.map((x: any) => x.agentId) : []));
        const incomingAgents = Array.isArray(post.personnel) ? post.personnel.map((x: any) => x.agentId) : [];
        if (incomingAgents.some((agentId: string) => existingAgents.has(agentId)) || new Set(incomingAgents).size !== incomingAgents.length) return "duplicate-agent";
        tx.set(ref, stripUndefinedDeep({ unitId, date, posts: [...posts, post], updatedAt: new Date().toISOString() }));
        return "created";
      });
      if (result === "created") {
        invalidateDocCache(collectionName, date);
        invalidateCollectionCache(collectionName);
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<RosterAppendResult> => {
      const ref = doc(db, collectionName, date);
      const snap = await tx.get(ref);
      const existing = snap.exists() ? snap.data() : null;
      const posts: any[] = Array.isArray(existing?.posts) ? existing.posts : [];
      if (post.id && posts.some((existingPost) => existingPost?.id === post.id)) return "duplicate-post-id";
      if (posts.length >= maxPosts) return "limit";
      const existingAgents = new Set(posts.flatMap((p: any) => Array.isArray(p.personnel) ? p.personnel.map((x: any) => x.agentId) : []));
      const incomingAgents = Array.isArray(post.personnel) ? post.personnel.map((x: any) => x.agentId) : [];
      if (incomingAgents.some((agentId: string) => existingAgents.has(agentId)) || new Set(incomingAgents).size !== incomingAgents.length) return "duplicate-agent";
      tx.set(ref, stripUndefinedDeep({ unitId, date, posts: [...posts, post], updatedAt: new Date().toISOString() }));
      return "created";
    });
    if (result === "created") {
      invalidateDocCache(collectionName, date);
      invalidateCollectionCache(collectionName);
    }
    return result;
  } catch (err) {
    logger.error({ err, collectionName, date }, "Atomic roster append failed");
    return "unavailable";
  }
}

const VOLUNTEER_NAME_RESERVATION_MS = 30 * 24 * 60 * 60 * 1000;

type VolunteerReservationData = {
  registrationId?: string;
  kind?: "phone" | "email" | "name";
  createdAt?: string;
  expiresAt?: number;
};

export type VolunteerRegistrationResult = "created" | "duplicate-phone" | "duplicate-email" | "duplicate-name" | "unavailable";

export async function createVolunteerRegistrationAtomically(
  registration: Record<string, any>,
  keys: {
    phoneHash: string;
    rawPhoneHash?: string;
    nationalPhoneHash?: string;
    emailHash?: string;
    fullNameHash: string;
    sameCanonicalPhone?: (existingData: Record<string, unknown>) => boolean;
  },
): Promise<VolunteerRegistrationResult> {
  const db = getDb();
  if (!db) return "unavailable";
  const reservationCollection = "volunteerRegistrationUniqueness";
  const reservationIds = [
    { kind: "phone" as const, key: keys.phoneHash },
    ...([...new Set([keys.rawPhoneHash, keys.nationalPhoneHash])]
      .filter((key): key is string => Boolean(key) && key !== keys.phoneHash)
      .map((key) => ({ kind: "phone" as const, key }))),
    ...(keys.emailHash ? [{ kind: "email" as const, key: keys.emailHash }] : []),
    { kind: "name" as const, key: `${keys.fullNameHash}:${registration.wilaya}` },
  ];
  const createdAtMs = Date.parse(typeof registration.createdAt === "string" ? registration.createdAt : "");
  const nameExpiresAt = Number.isFinite(createdAtMs) ? createdAtMs + VOLUNTEER_NAME_RESERVATION_MS : Date.now() + VOLUNTEER_NAME_RESERVATION_MS;

  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<VolunteerRegistrationResult> => {
        const refs = reservationIds.map(({ kind, key }) => ({ kind, legacyPhone: kind === "phone" && key !== keys.phoneHash, ref: db.collection(reservationCollection).doc(`${kind}-${key}`) }));
        const snapshots = await Promise.all(refs.map(({ ref }) => tx.get(ref)));
        const skipWrites = new Set<number>();
        for (let i = 0; i < snapshots.length; i++) {
          if (!snapshots[i].exists) continue;
          const data = snapshots[i].data() as VolunteerReservationData;
          if (!data.registrationId) return "unavailable";
          const existing = await tx.get(db.collection("volunteerRegistrations").doc(data.registrationId));
          const existingData = existing.exists ? existing.data() : null;
          // National keys are shared across countries; preserve their original owner.
          if (refs[i].legacyPhone && existingData && keys.sameCanonicalPhone?.(existingData as Record<string, unknown>) === false) {
            skipWrites.add(i);
            continue;
          }
          const rejected = existing.exists && existingData?.status === "rejected";
          const nameExpired = refs[i].kind === "name" && typeof data.expiresAt === "number" && data.expiresAt <= Date.now();
          if (existing.exists && !rejected && !nameExpired) {
            return refs[i].kind === "phone" ? "duplicate-phone" : refs[i].kind === "email" ? "duplicate-email" : "duplicate-name";
          }
        }
        for (const [i, { kind, ref }] of refs.entries()) {
          if (skipWrites.has(i)) continue;
          tx.set(ref, stripUndefinedDeep({
            registrationId: registration.id,
            kind,
            createdAt: registration.createdAt,
            ...(kind === "name" ? { expiresAt: nameExpiresAt } : {}),
          }));
        }
        tx.create(db.collection("volunteerRegistrations").doc(registration.id), stripUndefinedDeep(registration));
        return "created";
      });
      if (result === "created") {
        invalidateDocCache("volunteerRegistrations", registration.id);
        invalidateCollectionCache("volunteerRegistrations");
        for (const { kind, key } of reservationIds) {
          invalidateDocCache(reservationCollection, `${kind}-${key}`);
        }
        invalidateCollectionCache(reservationCollection);
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<VolunteerRegistrationResult> => {
      const refs = reservationIds.map(({ kind, key }) => ({ kind, legacyPhone: kind === "phone" && key !== keys.phoneHash, ref: doc(db, reservationCollection, `${kind}-${key}`) }));
      const snapshots = await Promise.all(refs.map(({ ref }) => tx.get(ref)));
      const skipWrites = new Set<number>();
      for (let i = 0; i < snapshots.length; i++) {
        if (!snapshots[i].exists()) continue;
        const data = snapshots[i].data() as VolunteerReservationData;
        if (!data.registrationId) return "unavailable";
        const existing = await tx.get(doc(db, "volunteerRegistrations", data.registrationId));
        const existingData = existing.exists() ? existing.data() : null;
        // National keys are shared across countries; preserve their original owner.
        if (refs[i].legacyPhone && existingData && keys.sameCanonicalPhone?.(existingData as Record<string, unknown>) === false) {
          skipWrites.add(i);
          continue;
        }
        const rejected = existing.exists() && existingData?.status === "rejected";
        const nameExpired = refs[i].kind === "name" && typeof data.expiresAt === "number" && data.expiresAt <= Date.now();
        if (existing.exists() && !rejected && !nameExpired) {
          return refs[i].kind === "phone" ? "duplicate-phone" : refs[i].kind === "email" ? "duplicate-email" : "duplicate-name";
        }
      }
      for (const [i, { kind, ref }] of refs.entries()) {
        if (skipWrites.has(i)) continue;
        tx.set(ref, stripUndefinedDeep({
          registrationId: registration.id,
          kind,
          createdAt: registration.createdAt,
          ...(kind === "name" ? { expiresAt: nameExpiresAt } : {}),
        }));
      }
      tx.set(doc(db, "volunteerRegistrations", registration.id), stripUndefinedDeep(registration));
      return "created";
    });
    if (result === "created") {
      invalidateDocCache("volunteerRegistrations", registration.id);
      invalidateCollectionCache("volunteerRegistrations");
      for (const { kind, key } of reservationIds) {
        invalidateDocCache(reservationCollection, `${kind}-${key}`);
      }
      invalidateCollectionCache(reservationCollection);
    }
    return result;
  } catch (err) {
    logger.error({ err, registrationId: registration.id }, "Atomic volunteer registration failed");
    return "unavailable";
  }
}

export type VolunteerApprovalResult = "updated" | "missing" | "badge-exists" | "unavailable";

export async function approveVolunteerAtomically(registrationId: string, registrationUpdate: Record<string, any>, badgeCode: string, badgeData: Record<string, any>): Promise<VolunteerApprovalResult> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<VolunteerApprovalResult> => {
        const registrationRef = db.collection("volunteerRegistrations").doc(registrationId);
        const registration = await tx.get(registrationRef);
        if (!registration.exists) return "missing";
        const badgeRef = db.collection("badgeCodes").doc(badgeCode);
        const badge = await tx.get(badgeRef);
        if (badge.exists) return "badge-exists";
        tx.update(registrationRef, stripUndefinedDeep(registrationUpdate));
        tx.create(badgeRef, stripUndefinedDeep(badgeData));
        return "updated";
      });
      if (result === "updated") {
        invalidateDocCache("volunteerRegistrations", registrationId);
        invalidateCollectionCache("volunteerRegistrations");
        invalidateDocCache("badgeCodes", badgeCode);
        invalidateCollectionCache("badgeCodes");
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<VolunteerApprovalResult> => {
      const registrationRef = doc(db, "volunteerRegistrations", registrationId);
      const registration = await tx.get(registrationRef);
      if (!registration.exists()) return "missing";
      const badgeRef = doc(db, "badgeCodes", badgeCode);
      const badge = await tx.get(badgeRef);
      if (badge.exists()) return "badge-exists";
      tx.update(registrationRef, stripUndefinedDeep(registrationUpdate));
      tx.set(badgeRef, stripUndefinedDeep(badgeData));
      return "updated";
    });
    if (result === "updated") {
      invalidateDocCache("volunteerRegistrations", registrationId);
      invalidateCollectionCache("volunteerRegistrations");
      invalidateDocCache("badgeCodes", badgeCode);
      invalidateCollectionCache("badgeCodes");
    }
    return result;
  } catch (err) {
    logger.error({ err, registrationId, badgeFingerprint: secretFingerprint(badgeCode) }, "Atomic volunteer approval failed");
    return "unavailable";
  }
}

export type TeamJoinResult =
  | { status: "joined"; member: Record<string, any>; tokenGen: number }
  | { status: "code-invalid" }
  | { status: "code-expired" }
  | { status: "code-exhausted" }
  | { status: "team-inactive" }
  | { status: "principal-blocked" }
  | { status: "unavailable" };

export type TeamJoinCodeRotationResult = "rotated" | "team-missing" | "team-inactive" | "code-exists" | "unavailable";

/**
 * Revoke the observed live codes and publish their replacement in one
 * transaction. `teams/{teamId}.activeJoinCode` is the shared write that
 * serializes concurrent rotations; reading its current code also catches a
 * code minted after the caller's collection snapshot. The transaction API
 * uses document reads only, so the same guard works with Admin and client SDKs.
 */
export async function rotateTeamJoinCodeAtomically(
  teamId: string,
  code: string,
  codeData: Record<string, unknown>,
  observedCodes: Array<{ id: string }>,
  now = Date.now()
): Promise<TeamJoinCodeRotationResult> {
  const db = getDb();
  if (!db) return "unavailable";
  const staleCutoff = now - 7 * 24 * 60 * 60 * 1000;
  try {
    const result = isAdminDb(db)
      ? await db.runTransaction(async (tx: AdminTransaction): Promise<TeamJoinCodeRotationResult> => {
          const teamRef = db.collection("teams").doc(teamId);
          const teamSnap = await tx.get(teamRef);
          if (!teamSnap.exists) return "team-missing";
          const team = teamSnap.data() || {};
          if (team.active === false) return "team-inactive";
          const ids = new Set(observedCodes.map((row) => row.id).filter(Boolean));
          if (typeof team.activeJoinCode === "string") ids.add(team.activeJoinCode);
          ids.add(code);
          const refs = new Map([...ids].map((id) => [id, db.collection("teamJoinCodes").doc(id)]));
          const snaps = await Promise.all([...refs].map(async ([id, ref]) => [id, await tx.get(ref)] as const));
          if (snaps.find(([id]) => id === code)?.[1].exists) return "code-exists";
          for (const [id, snap] of snaps) {
            if (id === code || !snap.exists) continue;
            const old = snap.data() || {};
            const dead = old.revoked === true || Number(old.expiresAt ?? 0) < now;
            const deadSince = Number(old.revokedAt ?? old.expiresAt ?? 0);
            if (dead && deadSince > 0 && deadSince < staleCutoff) {
              tx.delete(refs.get(id)!);
            } else if (old.teamId === teamId && old.revoked !== true) {
              tx.update(refs.get(id)!, { revoked: true, revokedAt: now });
            }
          }
          tx.update(teamRef, { activeJoinCode: code, joinCodeRotatedAt: now });
          tx.create(refs.get(code)!, stripUndefinedDeep(codeData));
          return "rotated";
        })
      : await (async () => {
          const { doc, runTransaction } = await import("firebase/firestore");
          return runTransaction(db, async (tx: ClientTransaction): Promise<TeamJoinCodeRotationResult> => {
            const teamRef = doc(db, "teams", teamId);
            const teamSnap = await tx.get(teamRef);
            if (!teamSnap.exists()) return "team-missing";
            const team = teamSnap.data();
            if (team.active === false) return "team-inactive";
            const ids = new Set(observedCodes.map((row) => row.id).filter(Boolean));
            if (typeof team.activeJoinCode === "string") ids.add(team.activeJoinCode);
            ids.add(code);
            const refs = new Map([...ids].map((id) => [id, doc(db, "teamJoinCodes", id)]));
            const snaps = await Promise.all([...refs].map(async ([id, ref]) => [id, await tx.get(ref)] as const));
            if (snaps.find(([id]) => id === code)?.[1].exists()) return "code-exists";
            for (const [id, snap] of snaps) {
              if (id === code || !snap.exists()) continue;
              const old = snap.data();
              const dead = old.revoked === true || Number(old.expiresAt ?? 0) < now;
              const deadSince = Number(old.revokedAt ?? old.expiresAt ?? 0);
              if (dead && deadSince > 0 && deadSince < staleCutoff) {
                tx.delete(refs.get(id)!);
              } else if (old.teamId === teamId && old.revoked !== true) {
                tx.update(refs.get(id)!, { revoked: true, revokedAt: now });
              }
            }
            tx.update(teamRef, { activeJoinCode: code, joinCodeRotatedAt: now });
            tx.set(refs.get(code)!, stripUndefinedDeep(codeData));
            return "rotated";
          });
        })();
    if (result === "rotated") {
      invalidateDocCache("teams", teamId);
      invalidateCollectionCache("teams");
      invalidateCollectionCache("teamJoinCodes");
      for (const row of observedCodes) invalidateDocCache("teamJoinCodes", row.id);
      invalidateDocCache("teamJoinCodes", code);
    }
    return result;
  } catch (err) {
    logger.error({ err, teamId }, "Atomic team join-code rotation failed");
    return "unavailable";
  }
}

/**
 * Team Mode (Phase 1): a join-code redemption that must be atomic because the
 * code carries a use budget. The pre-check in the route only filters obvious
 * misses; two devices submitting the last remaining use of a code MUST NOT
 * both pass. Inside one transaction the code doc is re-read fresh and
 * re-validated (revocation, expiry, use budget), the budget is incremented,
 * and the member record is upserted — so re-joining the same team from the
 * same principal reactivates the same member instead of duplicating it.
 *
 * B1 revocation: the redemption re-reads the member's `tokenGen` inside the
 * transaction and returns it so the route mints a token with the CURRENT
 * generation. B2 blocking: a principal the dispatcher explicitly blocked
 * (lost device) is rejected here INSIDE the transaction — no route-level
 * race can slip a blocked device back onto the map.
 */
export async function joinTeamAtomically(
  code: string,
  memberId: string,
  memberData: Record<string, any>
): Promise<TeamJoinResult> {
  const db = getDb();
  if (!db) return { status: "unavailable" };
  try {
    if (isAdminDb(db)) {
      const { FieldValue } = await import("firebase-admin/firestore");
      const result = await db.runTransaction(async (tx: any): Promise<TeamJoinResult> => {
        const codeRef = db.collection("teamJoinCodes").doc(code);
        const codeSnap = await tx.get(codeRef);
        if (!codeSnap.exists) return { status: "code-invalid" };
        const codeDoc = codeSnap.data() || {};
        const now = Date.now();
        if (codeDoc.revoked === true) return { status: "code-invalid" };
        const expiresAt = typeof codeDoc.expiresAt === "number" ? codeDoc.expiresAt : Date.parse(codeDoc.expiresAt);
        if (Number.isFinite(expiresAt) && now >= expiresAt) return { status: "code-expired" };

        // Rejoin-budget (Phase C): the member doc must be read BEFORE the
        // budget gate. An ACTIVE member's refresh rejoin is not a use — the
        // old order burned one of the code's maxUses on every refresh (6
        // vehicles × 2 refreshes/day exhausted a 12-use code within a shift).
        // Only a FIRST join or a re-admission after a removal (doc absent or
        // active:false) consumes the budget.
        const memberRef = db.collection("teamMembers").doc(memberId);
        const memberSnap = await tx.get(memberRef);
        const activeRefresh = memberSnap.exists && memberSnap.data()?.active !== false;

        const uses = Number(codeDoc.uses) || 0;
        const maxUses = Number(codeDoc.maxUses) || 0;
        if (!activeRefresh && maxUses > 0 && uses >= maxUses) return { status: "code-exhausted" };

        const teamRef = db.collection("teams").doc(codeDoc.teamId);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists) return { status: "code-invalid" };
        if (teamSnap.data()?.active === false) return { status: "team-inactive" };
        const blocked = teamSnap.data()?.blockedPrincipals;
        if (Array.isArray(blocked) && memberData.principal && blocked.includes(memberData.principal)) {
          return { status: "principal-blocked" };
        }

        const tokenGen = Number(memberSnap.data()?.tokenGen) || 0;
        const member = {
          ...memberData,
          // First join stamps joinedAt; a rejoin keeps the original (undefined
          // is stripped before the write, and merge:true preserves the field).
          joinedAt: memberSnap.exists ? undefined : now,
          rejoinCount: (Number(memberSnap.data()?.rejoinCount) || 0) + 1,
          lastSeenAt: now,
          active: true,
          // tokenGen is PRESERVED on rejoin: a bump applied while the member
          // was removed must survive the reactivation, or the removal's
          // revocation would be undone by the very act of rejoining.
          tokenGen: undefined,
        };
        tx.set(memberRef, stripUndefinedDeep(member), { merge: true });
        // Rejoin-budget: an active refresh refreshes the timestamp only; a
        // genuine first join or re-admission consumes one use.
        tx.update(codeRef, activeRefresh
          ? { lastUsedAt: now }
          : { uses: FieldValue.increment(1), lastUsedAt: now });
        return { status: "joined", member, tokenGen };
      });
      if (result.status === "joined") {
        invalidateDocCache("teamMembers", memberId);
        invalidateCollectionCache("teamMembers");
        invalidateDocCache("teamJoinCodes", code);
        invalidateCollectionCache("teamJoinCodes");
      }
      return result;
    }

    const { doc, runTransaction, increment } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<TeamJoinResult> => {
      const codeRef = doc(db, "teamJoinCodes", code);
      const codeSnap = await tx.get(codeRef);
      if (!codeSnap.exists()) return { status: "code-invalid" };
      const codeDoc = codeSnap.data() || {};
      const now = Date.now();
      if (codeDoc.revoked === true) return { status: "code-invalid" };
      const expiresAt = typeof codeDoc.expiresAt === "number" ? codeDoc.expiresAt : Date.parse(codeDoc.expiresAt);
      if (Number.isFinite(expiresAt) && now >= expiresAt) return { status: "code-expired" };

      // Rejoin-budget (Phase C): mirror of the admin-SDK branch above.
      const memberRef = doc(db, "teamMembers", memberId);
      const memberSnap = await tx.get(memberRef);
      const activeRefresh = memberSnap.exists() && memberSnap.data()?.active !== false;

      const uses = Number(codeDoc.uses) || 0;
      const maxUses = Number(codeDoc.maxUses) || 0;
      if (!activeRefresh && maxUses > 0 && uses >= maxUses) return { status: "code-exhausted" };

      const teamRef = doc(db, "teams", codeDoc.teamId);
      const teamSnap = await tx.get(teamRef);
      if (!teamSnap.exists()) return { status: "code-invalid" };
      if (teamSnap.data()?.active === false) return { status: "team-inactive" };
      const blocked = teamSnap.data()?.blockedPrincipals;
      if (Array.isArray(blocked) && memberData.principal && blocked.includes(memberData.principal)) {
        return { status: "principal-blocked" };
      }

      const tokenGen = Number(memberSnap.data()?.tokenGen) || 0;
      const member = {
        ...memberData,
        joinedAt: memberSnap.exists() ? undefined : now,
        rejoinCount: (Number(memberSnap.data()?.rejoinCount) || 0) + 1,
        lastSeenAt: now,
        active: true,
        tokenGen: undefined,
      };
      tx.set(memberRef, stripUndefinedDeep(member), { merge: true });
      // Rejoin-budget: mirror of the admin-SDK branch above.
      tx.update(codeRef, activeRefresh
        ? { lastUsedAt: now }
        : { uses: increment(1), lastUsedAt: now });
      return { status: "joined", member, tokenGen };
    });
    if (result.status === "joined") {
      invalidateDocCache("teamMembers", memberId);
      invalidateCollectionCache("teamMembers");
      invalidateDocCache("teamJoinCodes", code);
      invalidateCollectionCache("teamJoinCodes");
    }
    return result;
  } catch (err) {
    logger.error({ err, code: "[join-code]", memberId }, "Atomic team join failed");
    return { status: "unavailable" };
  }
}

export type MissionPhaseResult =
  | { status: "updated"; mission: Record<string, any> }
  | { status: "no-active-mission" }
  | { status: "stale-mission" }
  | { status: "unauthorized" }
  | { status: "unavailable" };

export interface ExpectedMissionIdentity {
  sosId: string;
  since: number;
}

/**
 * Team Mode (Phase 1): a field team marks its own phase progression on the
 * active mission (en_route → on_scene). Cleared stays admin-only (SOS resolve
 * frees teams via clearTeamMissionsForSos). Transactional read-then-write so
 * a team racing an admin resolve cannot resurrect a cleared mission.
 */
export async function setMissionPhaseAtomically(
  teamId: string,
  phase: "on_scene",
  expectedMission?: ExpectedMissionIdentity | null,
  now = Date.now(),
  memberSession?: { memberId: string; tokenGen: number },
): Promise<MissionPhaseResult> {
  const db = getDb();
  if (!db) return { status: "unavailable" };
  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: AdminTransaction): Promise<MissionPhaseResult> => {
        if (memberSession) {
          const memberSnap = await tx.get(db.collection("teamMembers").doc(memberSession.memberId));
          const teamSnap = await tx.get(db.collection("teams").doc(teamId));
          const member = memberSnap.exists ? memberSnap.data() : null;
          if (!member || member.teamId !== teamId || member.active === false ||
              (Number(member.tokenGen) || 0) !== memberSession.tokenGen ||
              !teamSnap.exists || teamSnap.data()?.active === false) return { status: "unauthorized" };
        }
        const missionRef = db.collection("teamMissions").doc(teamId);
        const missionSnap = await tx.get(missionRef);
        const current = missionSnap.exists ? missionSnap.data() || {} : null;
        const active = Boolean(current?.sosId) && current?.phase !== "cleared";
        if (!active) return expectedMission ? { status: "stale-mission" } : { status: "no-active-mission" };
        if (expectedMission !== undefined && (!expectedMission || current?.sosId !== expectedMission.sosId || (Number(current?.since) || 0) !== expectedMission.since)) {
          return { status: "stale-mission" };
        }
        const mission = { ...current, phase, phaseUpdatedAt: now };
        tx.update(missionRef, { phase, phaseUpdatedAt: now });
        return { status: "updated", mission };
      });
      if (result.status === "updated") {
        invalidateDocCache("teamMissions", teamId);
        invalidateCollectionCache("teamMissions");
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: ClientTransaction): Promise<MissionPhaseResult> => {
      if (memberSession) {
        const memberSnap = await tx.get(doc(db, "teamMembers", memberSession.memberId));
        const teamSnap = await tx.get(doc(db, "teams", teamId));
        const member = memberSnap.exists() ? memberSnap.data() : null;
        if (!member || member.teamId !== teamId || member.active === false ||
            (Number(member.tokenGen) || 0) !== memberSession.tokenGen ||
            !teamSnap.exists() || teamSnap.data()?.active === false) return { status: "unauthorized" };
      }
      const missionRef = doc(db, "teamMissions", teamId);
      const missionSnap = await tx.get(missionRef);
      const current = missionSnap.exists() ? missionSnap.data() : null;
      const active = Boolean(current?.sosId) && current?.phase !== "cleared";
      if (!active) return expectedMission ? { status: "stale-mission" } : { status: "no-active-mission" };
      if (expectedMission !== undefined && (!expectedMission || current?.sosId !== expectedMission.sosId || (Number(current?.since) || 0) !== expectedMission.since)) {
        return { status: "stale-mission" };
      }
      const mission = { ...current, phase, phaseUpdatedAt: now };
      tx.update(missionRef, { phase, phaseUpdatedAt: now });
      return { status: "updated", mission };
    });
    if (result.status === "updated") {
      invalidateDocCache("teamMissions", teamId);
      invalidateCollectionCache("teamMissions");
    }
    return result;
  } catch (err) {
    logger.error({ err, teamId, phase }, "Atomic mission phase update failed");
    return { status: "unavailable" };
  }
}

export type MissionClearResult =
  | { status: "cleared"; mission: Record<string, any> }
  | { status: "no-active-mission" }
  | { status: "unavailable" };

/**
 * B3 admin lever: force-clear a stuck team mission. Until now the ONLY thing
 * that freed a dispatched team was resolving its SOS — a mission whose SOS
 * record was deleted, or that raced a resolve, wedged the team as
 * "busy forever" with no operator escape. This is the same write SOS-resolve
 * performs, exposed as a deliberate dispatcher action inside a transaction so
 * a team racing a phase flip cannot resurrect the mission (same guard as
 * setMissionPhaseAtomically: cleared stays cleared).
 */
export async function clearTeamMissionAtomically(
  teamId: string,
  now = Date.now()
): Promise<MissionClearResult> {
  const db = getDb();
  if (!db) return { status: "unavailable" };
  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<MissionClearResult> => {
        const missionRef = db.collection("teamMissions").doc(teamId);
        const missionSnap = await tx.get(missionRef);
        if (!missionSnap.exists || missionSnap.data()?.phase === "cleared" || !missionSnap.data()?.sosId) {
          return { status: "no-active-mission" };
        }
        tx.update(missionRef, { phase: "cleared", clearedAt: now, clearedBy: "admin" });
        return { status: "cleared", mission: { ...missionSnap.data(), phase: "cleared", clearedAt: now } };
      });
      if (result.status === "cleared") {
        invalidateDocCache("teamMissions", teamId);
        invalidateCollectionCache("teamMissions");
      }
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<MissionClearResult> => {
      const missionRef = doc(db, "teamMissions", teamId);
      const missionSnap = await tx.get(missionRef);
      if (!missionSnap.exists() || missionSnap.data()?.phase === "cleared" || !missionSnap.data()?.sosId) {
        return { status: "no-active-mission" };
      }
      tx.update(missionRef, { phase: "cleared", clearedAt: now, clearedBy: "admin" });
      return { status: "cleared", mission: { ...missionSnap.data(), phase: "cleared", clearedAt: now } };
    });
    if (result.status === "cleared") {
      invalidateDocCache("teamMissions", teamId);
      invalidateCollectionCache("teamMissions");
    }
    return result;
  } catch (err) {
    logger.error({ err, teamId }, "Atomic mission clear failed");
    return { status: "unavailable" };
  }
}

export type PrincipalBlockResult = "blocked" | "unblocked" | "missing" | "unavailable";

export async function recordPendingPrincipalBlock(
  teamId: string,
  principal: string,
): Promise<"recorded" | "missing" | "unavailable"> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    const result = isAdminDb(db)
      ? await db.runTransaction(async (tx: any): Promise<"recorded" | "missing"> => {
          const teamRef = db.collection("teams").doc(teamId);
          const teamSnap = await tx.get(teamRef);
          if (!teamSnap.exists) return "missing";
          const data = teamSnap.data() || {};
          const pending = Array.isArray(data.pendingPrincipalBlocks)
            ? data.pendingPrincipalBlocks.filter((p: unknown) => typeof p === "string")
            : [];
          if (!pending.includes(principal)) tx.update(teamRef, { pendingPrincipalBlocks: [...pending, principal] });
          return "recorded";
        })
      : await (async () => {
          const { doc, runTransaction } = await import("firebase/firestore");
          return runTransaction(db, async (tx: any): Promise<"recorded" | "missing"> => {
            const teamRef = doc(db, "teams", teamId);
            const teamSnap = await tx.get(teamRef);
            if (!teamSnap.exists()) return "missing";
            const data = teamSnap.data() || {};
            const pending = Array.isArray(data.pendingPrincipalBlocks)
              ? data.pendingPrincipalBlocks.filter((p: unknown) => typeof p === "string")
              : [];
            if (!pending.includes(principal)) tx.update(teamRef, { pendingPrincipalBlocks: [...pending, principal] });
            return "recorded";
          });
        })();
    if (result === "recorded") {
      invalidateDocCache("teams", teamId);
      invalidateCollectionCache("teams");
    }
    return result;
  } catch (err) {
    logger.error({ err, teamId, principal: "[principal]" }, "Pending principal block could not be recorded");
    return "unavailable";
  }
}

/**
 * B2 device blocking: add/remove a principal on the team's blocklist. A
 * REMOVED member's device keeps its public principal (cookie) forever —
 * tokenGen revocation kills its token, but with a live join code it could
 * still mint a fresh one. A blocked principal is rejected INSIDE the join
 * transaction (joinTeamAtomically), and blocking advances its member token
 * generation so credentials minted before a delayed retry are revoked too.
 * Read-modify-write inside one transaction keeps the list collision-free
 * against concurrent block/unblock calls.
 */
export async function setPrincipalBlocked(
  teamId: string,
  principal: string,
  blocked: boolean
): Promise<PrincipalBlockResult> {
  const db = getDb();
  if (!db) return "unavailable";
  const memberId = `tm-${createHash("sha256").update(`${principal}:${teamId}`).digest("hex").slice(0, 16)}`;
  try {
    if (isAdminDb(db)) {
      const result = await db.runTransaction(async (tx: any): Promise<PrincipalBlockResult | "already-blocked" | "already-unblocked"> => {
        const teamRef = db.collection("teams").doc(teamId);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists) return "missing";
        const data = teamSnap.data() || {};
        const current: string[] = Array.isArray(data.blockedPrincipals)
          ? data.blockedPrincipals.filter((p: unknown) => typeof p === "string")
          : [];
        const pending: string[] = Array.isArray(data.pendingPrincipalBlocks)
          ? data.pendingPrincipalBlocks.filter((p: unknown) => typeof p === "string")
          : [];
        if (blocked && current.includes(principal)) {
          if (pending.includes(principal)) {
            tx.update(teamRef, { pendingPrincipalBlocks: pending.filter((p) => p !== principal) });
            return "blocked";
          }
          return "already-blocked"; // idempotent
        }
        if (!blocked && !current.includes(principal)) return "already-unblocked"; // idempotent
        const next = blocked ? [...current, principal] : current.filter((p) => p !== principal);
        const update: Record<string, unknown> = { blockedPrincipals: next };
        if (blocked) update.pendingPrincipalBlocks = pending.filter((p) => p !== principal);
        if (blocked) {
          const memberRef = db.collection("teamMembers").doc(memberId);
          const memberSnap = await tx.get(memberRef);
          const member = memberSnap.data() || {};
          if (memberSnap.exists && member.teamId === teamId && member.principal === principal) {
            tx.update(memberRef, { tokenGen: (Number(member.tokenGen) || 0) + 1 });
          }
        }
        tx.update(teamRef, update);
        return blocked ? "blocked" : "unblocked";
      });
      if (result === "blocked" || result === "unblocked") {
        invalidateDocCache("teams", teamId);
        invalidateCollectionCache("teams");
        if (blocked) {
          invalidateDocCache("teamMembers", memberId);
          invalidateCollectionCache("teamMembers");
        }
      }
      if (result === "already-blocked") return "blocked";
      if (result === "already-unblocked") return "unblocked";
      return result;
    }
    const { doc, runTransaction } = await import("firebase/firestore");
    const result = await runTransaction(db, async (tx: any): Promise<PrincipalBlockResult | "already-blocked" | "already-unblocked"> => {
      const teamRef = doc(db, "teams", teamId);
      const teamSnap = await tx.get(teamRef);
      if (!teamSnap.exists()) return "missing";
      const data = teamSnap.data() || {};
      const current: string[] = Array.isArray(data.blockedPrincipals)
        ? data.blockedPrincipals.filter((p: unknown) => typeof p === "string")
        : [];
      const pending: string[] = Array.isArray(data.pendingPrincipalBlocks)
        ? data.pendingPrincipalBlocks.filter((p: unknown) => typeof p === "string")
        : [];
      if (blocked && current.includes(principal)) {
        if (pending.includes(principal)) {
          tx.update(teamRef, { pendingPrincipalBlocks: pending.filter((p) => p !== principal) });
          return "blocked";
        }
        return "already-blocked";
      }
      if (!blocked && !current.includes(principal)) return "already-unblocked";
      const next = blocked ? [...current, principal] : current.filter((p) => p !== principal);
      const update: Record<string, unknown> = { blockedPrincipals: next };
      if (blocked) update.pendingPrincipalBlocks = pending.filter((p) => p !== principal);
      if (blocked) {
        const memberRef = doc(db, "teamMembers", memberId);
        const memberSnap = await tx.get(memberRef);
        const member = memberSnap.data() || {};
        if (memberSnap.exists() && member.teamId === teamId && member.principal === principal) {
          tx.update(memberRef, { tokenGen: (Number(member.tokenGen) || 0) + 1 });
        }
      }
      tx.update(teamRef, update);
      return blocked ? "blocked" : "unblocked";
    });
    if (result === "blocked" || result === "unblocked") {
      invalidateDocCache("teams", teamId);
      invalidateCollectionCache("teams");
      if (blocked) {
        invalidateDocCache("teamMembers", memberId);
        invalidateCollectionCache("teamMembers");
      }
    }
    if (result === "already-blocked") return "blocked";
    if (result === "already-unblocked") return "unblocked";
    return result;
  } catch (err) {
    logger.error({ err, teamId, principal: "[principal]" }, "Atomic principal block update failed");
    return "unavailable";
  }
}

/** Apply a small field update against the transaction's current document. */
async function updateCurrentDocument<T>(
  collectionName: string,
  id: string,
  decide: (current: Record<string, unknown> | null) => { result: T; update?: Record<string, unknown> },
): Promise<T> {
  const db = getDb();
  if (!db) throw new Error("Storage unavailable");
  let result: T;
  if (isAdminDb(db)) {
    result = await db.runTransaction(async (tx: AdminTransaction) => {
      const ref = db.collection(collectionName).doc(id);
      const snap = await tx.get(ref);
      const decision = decide(snap.exists ? snap.data() || {} : null);
      if (decision.update) tx.set(ref, decision.update, { merge: true });
      return decision.result;
    });
  } else {
    const { doc, runTransaction } = await import("firebase/firestore");
    result = await runTransaction(db, async (tx: ClientTransaction) => {
      const ref = doc(db, collectionName, id);
      const snap = await tx.get(ref);
      const decision = decide(snap.exists() ? snap.data() : null);
      if (decision.update) tx.set(ref, decision.update, { merge: true });
      return decision.result;
    });
  }
  invalidateDocCache(collectionName, id);
  invalidateCollectionCache(collectionName);
  return result;
}

export async function removeAgentFromRosterDay(collectionName: string, id: string, agentId: string): Promise<boolean> {
  try {
    return await updateCurrentDocument(collectionName, id, (current) => {
      if (!current || !Array.isArray(current.posts)) return { result: false };
      const posts: unknown[] = current.posts.map((post: unknown) => {
        if (!post || typeof post !== "object" || !("personnel" in post) || !Array.isArray(post.personnel)) return post;
        return { ...post, personnel: post.personnel.filter((person: unknown) =>
          !person || typeof person !== "object" || !("agentId" in person) || person.agentId !== agentId
        ) };
      });
      return { result: true, update: { posts, updatedAt: new Date().toISOString() } };
    });
  } catch (err) {
    logger.warn({ err, id }, "Roster cleanup unavailable");
    return false;
  }
}

export async function deactivateTeamMemberIfGeneration(
  memberId: string, teamId: string, tokenGen: number,
): Promise<"left" | "missing" | "revoked" | "unavailable"> {
  try {
    return await updateCurrentDocument<"left" | "missing" | "revoked">("teamMembers", memberId, (current) => {
      if (!current || current.teamId !== teamId) return { result: "missing" };
      if ((Number(current.tokenGen) || 0) !== tokenGen) return { result: "revoked" };
      return { result: "left", update: { active: false, leftAt: Date.now(), tokenGen: tokenGen + 1 } };
    });
  } catch (err) {
    logger.warn({ err, memberId }, "Team leave unavailable");
    return "unavailable";
  }
}
