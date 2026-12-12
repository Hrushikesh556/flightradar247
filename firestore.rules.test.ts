/**
 * Dirty Dozen Security Rules Verification Suite
 * Verifies all 12 adversarial payloads against firestore.rules using @firebase/rules-unit-testing.
 */

export interface DirtyDozenScenario {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SCENARIOS: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Identity Spoofing on User Create',
    targetPath: '/users/victim_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      uid: 'victim_uid',
      email: 'attacker@example.com',
      displayName: 'Attacker',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    targetPath: '/users/unverified_uid',
    operation: 'create',
    auth: { uid: 'unverified_uid', email: 'unverified@example.com', email_verified: false },
    payload: {
      uid: 'unverified_uid',
      email: 'unverified@example.com',
      displayName: 'Unverified',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Privilege Escalation Field (Ghost Field)',
    targetPath: '/users/alice_uid',
    operation: 'create',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice_uid',
      email: 'alice@example.com',
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-User PII Read',
    targetPath: '/users/bob_uid',
    operation: 'get',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned Subcollection Write (No Parent Profile)',
    targetPath: '/users/orphan_uid/savedFlights/449683',
    operation: 'create',
    auth: { uid: 'orphan_uid', email: 'orphan@example.com', email_verified: true },
    payload: {
      id: 1,
      userId: 'orphan_uid',
      icao24: '449683',
      isFavorite: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Document ID Poisoning',
    targetPath: `/users/alice_uid/savedFlights/${'a'.repeat(1500)}`,
    operation: 'create',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      id: 2,
      userId: 'alice_uid',
      icao24: '449683',
      isFavorite: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client Timestamp Forgery',
    targetPath: '/users/alice_uid',
    operation: 'create',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice_uid',
      email: 'alice@example.com',
      createdAt: new Date('2020-01-01T00:00:00Z'),
      updatedAt: new Date('2020-01-01T00:00:00Z'),
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable Field Mutation (icao24 / userId / createdAt)',
    targetPath: '/users/alice_uid/savedFlights/449683',
    operation: 'update',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      icao24: 'aaaaaa',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Enum & Range Violation on Preferences',
    targetPath: '/users/alice_uid/preferences/default',
    operation: 'update',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      altitudeUnit: 'leagues',
      refreshIntervalSec: 1,
      defaultLat: 240,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Value Poisoning / Oversized Notes',
    targetPath: '/users/alice_uid/savedFlights/449683',
    operation: 'update',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      notes: 'x'.repeat(10000),
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Arbitrary Preference Document ID',
    targetPath: '/users/alice_uid/preferences/custom_id',
    operation: 'create',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    payload: {
      userId: 'alice_uid',
      altitudeUnit: 'ft',
      speedUnit: 'kts',
      refreshIntervalSec: 8,
      showAirportMarkers: true,
      showTrackLines: true,
      defaultLat: 39.8,
      defaultLon: -98.5,
      defaultZoom: 4,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unauthorized Collection List Query',
    targetPath: '/users/bob_uid/savedFlights',
    operation: 'list',
    auth: { uid: 'alice_uid', email: 'alice@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
];

export async function verifyDirtyDozenWithEmulator(rulesSource: string): Promise<void> {
  // Dynamically resolved only when running inside Firebase Rules Unit Testing harness
  const modName = '@firebase/rules-unit-testing';
  const testing = await import(/* @vite-ignore */ modName);
  const testEnv = await testing.initializeTestEnvironment({
    projectId: 'bustling-mark-3wjkk',
    firestore: { rules: rulesSource },
  });

  try {
    for (const scenario of DIRTY_DOZEN_SCENARIOS) {
      const ctx = scenario.auth
        ? testEnv.authenticatedContext(scenario.auth.uid, {
            email: scenario.auth.email,
            email_verified: scenario.auth.email_verified,
          })
        : testEnv.unauthenticatedContext();
      const db = ctx.firestore();
      if (scenario.operation === 'get') {
        await testing.assertFails(db.doc(scenario.targetPath).get());
      } else if (scenario.operation === 'list') {
        await testing.assertFails(db.collection(scenario.targetPath).get());
      } else if (scenario.operation === 'create') {
        await testing.assertFails(db.doc(scenario.targetPath).set(scenario.payload || {}));
      } else if (scenario.operation === 'update') {
        await testing.assertFails(db.doc(scenario.targetPath).update(scenario.payload || {}));
      } else if (scenario.operation === 'delete') {
        await testing.assertFails(db.doc(scenario.targetPath).delete());
      }
    }
  } finally {
    await testEnv.cleanup();
  }
}
