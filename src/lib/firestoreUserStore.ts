import { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  SavedFlightRecord,
  SavedSearchRecord,
  UserPreferencesRecord,
} from '../types/aviation.ts';
import { OperationType, db, handleFirestoreError } from './firebase.ts';

// Constants synchronized verbatim with firebase-blueprint.json & firestore.rules
const UID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const UID_MAX_LEN = 128;
const EMAIL_MAX_LEN = 254;
const DISPLAY_NAME_MAX_LEN = 120;
const ICAO24_PATTERN = /^[a-f0-9]{4,12}$/;
const CALLSIGN_MAX_LEN = 24;
const REGISTRATION_MAX_LEN = 24;
const AIRCRAFT_TYPE_MAX_LEN = 16;
const ICAO_CODE_MAX_LEN = 8;
const NOTES_MAX_LEN = 500;
const SEARCH_LABEL_MAX_LEN = 80;
const SEARCH_QUERY_MAX_LEN = 80;
const FILTERS_JSON_MAX_LEN = 2000;

let idSeed = 0;
function nextPositiveIntId(): number {
  const now = Math.floor(Date.now());
  idSeed = now > idSeed ? now : idSeed + 1;
  return idSeed;
}

function assertValidUid(uid: string): string {
  const trimmed = uid.trim();
  if (!trimmed || trimmed.length > UID_MAX_LEN || !UID_PATTERN.test(trimmed)) {
    throw new Error('Invalid Firebase user identifier');
  }
  return trimmed;
}

function sanitizeOptionalString(
  value: string | null | undefined,
  maxLen: number
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function sanitizeRequiredString(
  value: string,
  maxLen: number,
  fieldName: string
): string {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    throw new Error(`${fieldName} is required`);
  }
  return trimmed.slice(0, maxLen);
}

function sanitizePreferences(
  prefs: Partial<UserPreferencesRecord>,
  fallback: UserPreferencesRecord
): UserPreferencesRecord {
  const altitudeUnit =
    prefs.altitudeUnit === 'm' || prefs.altitudeUnit === 'ft'
      ? prefs.altitudeUnit
      : fallback.altitudeUnit;
  const speedUnit =
    prefs.speedUnit === 'kmh' ||
    prefs.speedUnit === 'mph' ||
    prefs.speedUnit === 'kts'
      ? prefs.speedUnit
      : fallback.speedUnit;
  const refreshRaw = Number(
    prefs.refreshIntervalSec ?? fallback.refreshIntervalSec
  );
  const refreshIntervalSec = Math.min(
    60,
    Math.max(5, Math.round(Number.isFinite(refreshRaw) ? refreshRaw : 8))
  );
  const latRaw = Number(prefs.defaultLat ?? fallback.defaultLat);
  const defaultLat = Math.min(
    85,
    Math.max(-85, Number.isFinite(latRaw) ? latRaw : 39.8)
  );
  const lonRaw = Number(prefs.defaultLon ?? fallback.defaultLon);
  const defaultLon = Math.min(
    180,
    Math.max(-180, Number.isFinite(lonRaw) ? lonRaw : -98.5)
  );
  const zoomRaw = Number(prefs.defaultZoom ?? fallback.defaultZoom);
  const defaultZoom = Math.min(
    18,
    Math.max(1, Number.isFinite(zoomRaw) ? zoomRaw : 4)
  );

  return {
    altitudeUnit,
    speedUnit,
    refreshIntervalSec,
    showAirportMarkers:
      typeof prefs.showAirportMarkers === 'boolean'
        ? prefs.showAirportMarkers
        : fallback.showAirportMarkers,
    showTrackLines:
      typeof prefs.showTrackLines === 'boolean'
        ? prefs.showTrackLines
        : fallback.showTrackLines,
    defaultLat,
    defaultLon,
    defaultZoom,
  };
}

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

export async function ensureFirestoreUserProfile(user: User): Promise<void> {
  const uid = assertValidUid(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  const email = sanitizeRequiredString(
    user.email || `${uid}@users.skytrack.local`,
    EMAIL_MAX_LEN,
    'email'
  );
  const displayName = sanitizeOptionalString(
    user.displayName,
    DISPLAY_NAME_MAX_LEN
  );

  if (!snap.exists()) {
    const payload: Record<string, unknown> = {
      uid,
      email,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (displayName !== undefined) {
      payload.displayName = displayName;
    }
    try {
      await setDoc(ref, payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return;
  }

  const existingData = snap.data();
  const needsUpdate =
    existingData.email !== email ||
    (displayName !== undefined && existingData.displayName !== displayName);
  if (needsUpdate) {
    const patch: Record<string, unknown> = {
      email,
      updatedAt: serverTimestamp(),
    };
    if (displayName !== undefined) {
      patch.displayName = displayName;
    }
    try {
      await updateDoc(ref, patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function ensureFirestoreDefaultPreferences(
  uidRaw: string,
  defaults: UserPreferencesRecord
): Promise<void> {
  const uid = assertValidUid(uidRaw);
  const path = `users/${uid}/preferences/default`;
  const ref = doc(db, 'users', uid, 'preferences', 'default');

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    const sanitized = sanitizePreferences(defaults, defaults);
    try {
      await setDoc(ref, {
        userId: uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
}

export function subscribeFirestorePreferences(
  uidRaw: string,
  defaults: UserPreferencesRecord,
  onChange: (prefs: UserPreferencesRecord) => void
): () => void {
  const uid = assertValidUid(uidRaw);
  const path = `users/${uid}/preferences/default`;
  const ref = doc(db, 'users', uid, 'preferences', 'default');

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Partial<UserPreferencesRecord>;
      onChange(sanitizePreferences(data, defaults));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeFirestoreSavedFlights(
  uidRaw: string,
  onChange: (flights: SavedFlightRecord[]) => void
): () => void {
  const uid = assertValidUid(uidRaw);
  const path = `users/${uid}/savedFlights`;
  const q = query(collection(db, 'users', uid, 'savedFlights'), where('userId', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedFlightRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: typeof data.id === 'number' ? data.id : nextPositiveIntId(),
          icao24: String(data.icao24 || d.id),
          callsign: typeof data.callsign === 'string' ? data.callsign : null,
          registration:
            typeof data.registration === 'string' ? data.registration : null,
          aircraftType:
            typeof data.aircraftType === 'string' ? data.aircraftType : null,
          originIcao:
            typeof data.originIcao === 'string' ? data.originIcao : null,
          destinationIcao:
            typeof data.destinationIcao === 'string'
              ? data.destinationIcao
              : null,
          notes: typeof data.notes === 'string' ? data.notes : null,
          isFavorite: Boolean(data.isFavorite),
          createdAt: toIsoTimestamp(data.createdAt),
        };
      });
      items.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      onChange(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeFirestoreSavedSearches(
  uidRaw: string,
  onChange: (searches: SavedSearchRecord[]) => void
): () => void {
  const uid = assertValidUid(uidRaw);
  const path = `users/${uid}/savedSearches`;
  const q = query(collection(db, 'users', uid, 'savedSearches'), where('userId', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedSearchRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: typeof data.id === 'number' ? data.id : nextPositiveIntId(),
          label: String(data.label || ''),
          query: String(data.query || ''),
          filtersJson:
            typeof data.filtersJson === 'string' ? data.filtersJson : null,
          createdAt: toIsoTimestamp(data.createdAt),
        };
      });
      items.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      onChange(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertFirestoreSavedFlight(
  uidRaw: string,
  payload: {
    icao24: string;
    callsign?: string | null;
    registration?: string | null;
    aircraftType?: string | null;
    originIcao?: string | null;
    destinationIcao?: string | null;
    notes?: string | null;
    isFavorite?: boolean;
  }
): Promise<void> {
  const uid = assertValidUid(uidRaw);
  const icao24 = payload.icao24.trim().toLowerCase();
  if (!ICAO24_PATTERN.test(icao24)) {
    throw new Error('Invalid ICAO24 hex identifier');
  }

  const path = `users/${uid}/savedFlights/${icao24}`;
  const ref = doc(db, 'users', uid, 'savedFlights', icao24);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  const callsign = sanitizeOptionalString(payload.callsign, CALLSIGN_MAX_LEN);
  const registration = sanitizeOptionalString(
    payload.registration,
    REGISTRATION_MAX_LEN
  );
  const aircraftType = sanitizeOptionalString(
    payload.aircraftType,
    AIRCRAFT_TYPE_MAX_LEN
  );
  const originIcao = sanitizeOptionalString(
    payload.originIcao,
    ICAO_CODE_MAX_LEN
  );
  const destinationIcao = sanitizeOptionalString(
    payload.destinationIcao,
    ICAO_CODE_MAX_LEN
  );
  const notes = sanitizeOptionalString(payload.notes, NOTES_MAX_LEN);
  const isFavorite = payload.isFavorite ?? true;

  if (snap.exists()) {
    const patch: Record<string, unknown> = {
      isFavorite,
      updatedAt: serverTimestamp(),
    };
    if (callsign !== undefined) patch.callsign = callsign;
    if (registration !== undefined) patch.registration = registration;
    if (aircraftType !== undefined) patch.aircraftType = aircraftType;
    if (originIcao !== undefined) patch.originIcao = originIcao;
    if (destinationIcao !== undefined) patch.destinationIcao = destinationIcao;
    if (notes !== undefined) {
      patch.notes = notes;
    } else if (payload.notes === '' || payload.notes === null) {
      patch.notes = deleteField();
    }
    try {
      await updateDoc(ref, patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    return;
  }

  const docData: Record<string, unknown> = {
    id: nextPositiveIntId(),
    userId: uid,
    icao24,
    isFavorite,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (callsign !== undefined) docData.callsign = callsign;
  if (registration !== undefined) docData.registration = registration;
  if (aircraftType !== undefined) docData.aircraftType = aircraftType;
  if (originIcao !== undefined) docData.originIcao = originIcao;
  if (destinationIcao !== undefined) docData.destinationIcao = destinationIcao;
  if (notes !== undefined) docData.notes = notes;

  try {
    await setDoc(ref, docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteFirestoreSavedFlight(
  uidRaw: string,
  icao24Raw: string
): Promise<void> {
  const uid = assertValidUid(uidRaw);
  const icao24 = icao24Raw.trim().toLowerCase();
  if (!ICAO24_PATTERN.test(icao24)) {
    throw new Error('Invalid ICAO24 hex identifier');
  }
  const path = `users/${uid}/savedFlights/${icao24}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedFlights', icao24));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createFirestoreSavedSearch(
  uidRaw: string,
  payload: {
    label: string;
    query: string;
    filtersJson?: string | null;
  }
): Promise<void> {
  const uid = assertValidUid(uidRaw);
  const id = nextPositiveIntId();
  const searchId = `search_${id}`;
  const path = `users/${uid}/savedSearches/${searchId}`;

  const label = sanitizeRequiredString(
    payload.label,
    SEARCH_LABEL_MAX_LEN,
    'label'
  );
  const queryText = sanitizeRequiredString(
    payload.query,
    SEARCH_QUERY_MAX_LEN,
    'query'
  );
  const filtersJson = sanitizeOptionalString(
    payload.filtersJson,
    FILTERS_JSON_MAX_LEN
  );

  const docData: Record<string, unknown> = {
    id,
    userId: uid,
    label,
    query: queryText,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (filtersJson !== undefined) {
    docData.filtersJson = filtersJson;
  }

  try {
    await setDoc(doc(db, 'users', uid, 'savedSearches', searchId), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteFirestoreSavedSearch(
  uidRaw: string,
  searchIdNum: number
): Promise<void> {
  const uid = assertValidUid(uidRaw);
  if (!Number.isInteger(searchIdNum) || searchIdNum <= 0) {
    throw new Error('Invalid saved search ID');
  }
  const searchId = `search_${searchIdNum}`;
  const path = `users/${uid}/savedSearches/${searchId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedSearches', searchId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateFirestorePreferences(
  uidRaw: string,
  updates: Partial<UserPreferencesRecord>,
  currentPrefs: UserPreferencesRecord,
  defaults: UserPreferencesRecord
): Promise<void> {
  const uid = assertValidUid(uidRaw);
  await ensureFirestoreDefaultPreferences(uid, defaults);
  const path = `users/${uid}/preferences/default`;
  const merged = sanitizePreferences({ ...currentPrefs, ...updates }, defaults);
  try {
    await updateDoc(doc(db, 'users', uid, 'preferences', 'default'), {
      ...merged,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchFirestoreAccountSnapshot(
  uidRaw: string,
  defaults: UserPreferencesRecord
): Promise<{
  preferences: UserPreferencesRecord;
  savedFlights: SavedFlightRecord[];
  savedSearches: SavedSearchRecord[];
}> {
  const uid = assertValidUid(uidRaw);

  const prefsPath = `users/${uid}/preferences/default`;
  let prefs = defaults;
  try {
    const prefSnap = await getDoc(doc(db, 'users', uid, 'preferences', 'default'));
    if (prefSnap.exists()) {
      prefs = sanitizePreferences(
        prefSnap.data() as Partial<UserPreferencesRecord>,
        defaults
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, prefsPath);
  }

  const flightsPath = `users/${uid}/savedFlights`;
  let savedFlights: SavedFlightRecord[] = [];
  try {
    const flightSnaps = await getDocs(
      query(collection(db, 'users', uid, 'savedFlights'), where('userId', '==', uid))
    );
    savedFlights = flightSnaps.docs.map((d) => {
      const data = d.data();
      return {
        id: typeof data.id === 'number' ? data.id : nextPositiveIntId(),
        icao24: String(data.icao24 || d.id),
        callsign: typeof data.callsign === 'string' ? data.callsign : null,
        registration:
          typeof data.registration === 'string' ? data.registration : null,
        aircraftType:
          typeof data.aircraftType === 'string' ? data.aircraftType : null,
        originIcao:
          typeof data.originIcao === 'string' ? data.originIcao : null,
        destinationIcao:
          typeof data.destinationIcao === 'string' ? data.destinationIcao : null,
        notes: typeof data.notes === 'string' ? data.notes : null,
        isFavorite: Boolean(data.isFavorite),
        createdAt: toIsoTimestamp(data.createdAt),
      };
    });
    savedFlights.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, flightsPath);
  }

  const searchesPath = `users/${uid}/savedSearches`;
  let savedSearches: SavedSearchRecord[] = [];
  try {
    const searchSnaps = await getDocs(
      query(collection(db, 'users', uid, 'savedSearches'), where('userId', '==', uid))
    );
    savedSearches = searchSnaps.docs.map((d) => {
      const data = d.data();
      return {
        id: typeof data.id === 'number' ? data.id : nextPositiveIntId(),
        label: String(data.label || ''),
        query: String(data.query || ''),
        filtersJson:
          typeof data.filtersJson === 'string' ? data.filtersJson : null,
        createdAt: toIsoTimestamp(data.createdAt),
      };
    });
    savedSearches.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, searchesPath);
  }

  return { preferences: prefs, savedFlights, savedSearches };
}
