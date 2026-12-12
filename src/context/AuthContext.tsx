import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import {
  createFirestoreSavedSearch,
  deleteFirestoreSavedFlight,
  deleteFirestoreSavedSearch,
  ensureFirestoreDefaultPreferences,
  ensureFirestoreUserProfile,
  fetchFirestoreAccountSnapshot,
  subscribeFirestorePreferences,
  subscribeFirestoreSavedFlights,
  subscribeFirestoreSavedSearches,
  updateFirestorePreferences,
  upsertFirestoreSavedFlight,
} from '../lib/firestoreUserStore.ts';
import {
  SavedFlightRecord,
  SavedSearchRecord,
  UserPreferencesRecord,
} from '../types/aviation.ts';

function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const DEFAULT_PREFS: UserPreferencesRecord = {
  altitudeUnit: 'ft',
  speedUnit: 'kts',
  refreshIntervalSec: 8,
  showAirportMarkers: true,
  showTrackLines: true,
  defaultLat: 39.8,
  defaultLon: -98.5,
  defaultZoom: 4,
};

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isAuthReady: boolean;
  authError: string | null;
  authPopupBlocked: boolean;
  clearAuthError: () => void;
  preferences: UserPreferencesRecord;
  savedFlights: SavedFlightRecord[];
  favoriteAircraft: SavedFlightRecord[];
  savedSearches: SavedSearchRecord[];
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  saveFlight: (payload: {
    icao24: string;
    callsign?: string | null;
    registration?: string | null;
    aircraftType?: string | null;
    originIcao?: string | null;
    destinationIcao?: string | null;
    notes?: string | null;
    isFavorite?: boolean;
  }) => Promise<void>;
  removeSavedFlight: (id: number) => Promise<void>;
  saveSearch: (payload: {
    label: string;
    query: string;
    filtersJson?: string | null;
  }) => Promise<void>;
  removeSavedSearch: (id: number) => Promise<void>;
  updatePreferences: (
    updates: Partial<UserPreferencesRecord>
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authPopupBlocked, setAuthPopupBlocked] = useState(false);
  const [preferences, setPreferences] =
    useState<UserPreferencesRecord>(DEFAULT_PREFS);
  const [savedFlights, setSavedFlights] = useState<SavedFlightRecord[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearchRecord[]>([]);
  const preferencesRef = useRef<UserPreferencesRecord>(DEFAULT_PREFS);
  preferencesRef.current = preferences;
  const savedFlightsRef = useRef<SavedFlightRecord[]>([]);
  savedFlightsRef.current = savedFlights;
  const signInInFlightRef = useRef(false);

  useEffect(() => {
    let unsubPrefs: (() => void) | null = null;
    let unsubFlights: (() => void) | null = null;
    let unsubSearches: (() => void) | null = null;
    let cancelled = false;

    const cleanupListeners = () => {
      if (unsubPrefs) {
        unsubPrefs();
        unsubPrefs = null;
      }
      if (unsubFlights) {
        unsubFlights();
        unsubFlights = null;
      }
      if (unsubSearches) {
        unsubSearches();
        unsubSearches = null;
      }
    };

    if (!isEmbeddedIframe()) {
      void getRedirectResult(auth).catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : 'Google sign-in redirect failed';
        setAuthError(message);
      });
    }

    const unsubscribeAuth = onAuthStateChanged(auth, async (nextUser) => {
      cleanupListeners();
      setUser(nextUser);
      setIsAuthReady(false);

      if (nextUser) {
        setAuthError(null);
        setAuthPopupBlocked(false);
        try {
          if (nextUser.emailVerified) {
            await ensureFirestoreUserProfile(nextUser);
            await ensureFirestoreDefaultPreferences(nextUser.uid, DEFAULT_PREFS);
          }

          if (cancelled) return;
          const initial = await fetchFirestoreAccountSnapshot(
            nextUser.uid,
            DEFAULT_PREFS
          );
          if (cancelled) return;
          setPreferences(initial.preferences);
          setSavedFlights(initial.savedFlights);
          setSavedSearches(initial.savedSearches);

          unsubPrefs = subscribeFirestorePreferences(
            nextUser.uid,
            DEFAULT_PREFS,
            (nextPrefs) => setPreferences(nextPrefs)
          );
          unsubFlights = subscribeFirestoreSavedFlights(
            nextUser.uid,
            (nextFlights) => setSavedFlights(nextFlights)
          );
          unsubSearches = subscribeFirestoreSavedSearches(
            nextUser.uid,
            (nextSearches) => setSavedSearches(nextSearches)
          );
        } catch (err) {
          console.warn('Failed initializing Firestore account sync:', err);
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Failed to initialize Firestore user session'
          );
        } finally {
          if (!cancelled) {
            setIsAuthReady(true);
            setLoading(false);
          }
        }
      } else {
        setSavedFlights([]);
        setSavedSearches([]);
        setPreferences(DEFAULT_PREFS);
        setIsAuthReady(true);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      cleanupListeners();
      unsubscribeAuth();
    };
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setAuthPopupBlocked(false);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthPopupBlocked(false);
    if (signInInFlightRef.current) return;
    signInInFlightRef.current = true;
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';

      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        if (!isEmbeddedIframe()) {
          try {
            await signInWithRedirect(auth, googleAuthProvider);
            return;
          } catch (redirectErr: unknown) {
            const redirectMessage =
              redirectErr instanceof Error
                ? redirectErr.message
                : 'Google sign-in redirect failed';
            setAuthError(redirectMessage);
            return;
          }
        }
        setAuthPopupBlocked(true);
        setAuthError(
          'Your browser blocked the Google sign-in popup inside the embedded preview. Allow popups for this site and retry, or open flightradar247 in a new tab.'
        );
        return;
      }

      if (
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/popup-closed-by-user'
      ) {
        return;
      }

      if (code === 'auth/unauthorized-domain' && typeof window !== 'undefined') {
        setAuthError(
          `Domain "${window.location.hostname}" is not in Firebase Authentication Authorized domains.`
        );
        return;
      }

      const message =
        err instanceof Error ? err.message : 'Google sign-in failed';
      setAuthError(message);
    } finally {
      signInInFlightRef.current = false;
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    setAuthPopupBlocked(false);
    await signOut(auth);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    if (user.emailVerified) {
      await ensureFirestoreUserProfile(user);
    }
    const snapshot = await fetchFirestoreAccountSnapshot(user.uid, DEFAULT_PREFS);
    setPreferences(snapshot.preferences);
    setSavedFlights(snapshot.savedFlights);
    setSavedSearches(snapshot.savedSearches);
  }, [user]);

  const saveFlight = useCallback(
    async (payload: {
      icao24: string;
      callsign?: string | null;
      registration?: string | null;
      aircraftType?: string | null;
      originIcao?: string | null;
      destinationIcao?: string | null;
      notes?: string | null;
      isFavorite?: boolean;
    }) => {
      if (!user) throw new Error('Sign in required');
      await upsertFirestoreSavedFlight(user.uid, payload);
    },
    [user]
  );

  const removeSavedFlight = useCallback(
    async (id: number) => {
      if (!user) throw new Error('Sign in required');
      const target = savedFlightsRef.current.find((f) => f.id === id);
      if (target) {
        await deleteFirestoreSavedFlight(user.uid, target.icao24);
      }
    },
    [user]
  );

  const saveSearch = useCallback(
    async (payload: {
      label: string;
      query: string;
      filtersJson?: string | null;
    }) => {
      if (!user) throw new Error('Sign in required');
      await createFirestoreSavedSearch(user.uid, payload);
    },
    [user]
  );

  const removeSavedSearch = useCallback(
    async (id: number) => {
      if (!user) throw new Error('Sign in required');
      await deleteFirestoreSavedSearch(user.uid, id);
    },
    [user]
  );

  const updatePreferences = useCallback(
    async (updates: Partial<UserPreferencesRecord>) => {
      setPreferences((prev) => ({ ...prev, ...updates }));
      if (!user || !user.emailVerified) return;
      await updateFirestorePreferences(
        user.uid,
        updates,
        preferencesRef.current,
        DEFAULT_PREFS
      );
    },
    [user]
  );

  const favoriteAircraft = useMemo(
    () => savedFlights.filter((flight) => flight.isFavorite),
    [savedFlights]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthReady,
        authError,
        authPopupBlocked,
        clearAuthError,
        preferences,
        savedFlights,
        favoriteAircraft,
        savedSearches,
        signInWithGoogle,
        logout,
        refreshProfile,
        saveFlight,
        removeSavedFlight,
        saveSearch,
        removeSavedSearch,
        updatePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
