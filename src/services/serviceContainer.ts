/**
 * @file container.ts
 * @description Simple dependency injection container.
 *
 *              ONLY file that knows concrete implementations.
 *              Swapping a provider = changing ONE line here.
 *
 * @module services/serviceContainer
 */

// [ADDED] DI Container — dependency wire-up
import type { QueryClient } from '@tanstack/react-query'; // [ADDED]
import { createMMKV } from 'react-native-mmkv';
import type { IAnonymousAuthService } from '@services/domain/auth/IAnonymousAuthService'; // [ADDED] Anonymous Auth
import type { IBiometricService } from '@services/domain/biometric/IBiometricService'; // [ADDED] F8
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter'; // [ADDED]
import type { IGeocodeService } from '@services/domain/geocode/IGeocodeService'; // [ADDED]
import { SearchAddressUseCase } from '@services/domain/geocode/SearchAddressUseCase'; // [ADDED]
import { GetCurrentLocationUseCase } from '@services/domain/geolocation/GetCurrentLocationUseCase'; // [ADDED]
import type { IGeolocationService } from '@services/domain/geolocation/IGeolocationService'; // [ADDED]
import { CalculateMidpointUseCase } from '@services/domain/midpoint/CalculateMidpointUseCase'; // [ADDED]
import type { IPOIService } from '@services/domain/poi/IPOIService'; // [ADDED]
import { SearchPOIUseCase } from '@services/domain/poi/SearchPOIUseCase'; // [ADDED]
import type { IRealtimeService } from '@services/domain/realtime/IRealtimeService'; // [ADDED] F4
import { TrackParticipantsUseCase } from '@services/domain/realtime/TrackParticipantsUseCase'; // [ADDED] F4
import type { ISessionShareService } from '@services/domain/sharing/ISessionShareService'; // [ADDED] F5
import { JoinSessionUseCase } from '@services/domain/sharing/JoinSessionUseCase'; // [ADDED] F5
import { ShareSessionUseCase } from '@services/domain/sharing/ShareSessionUseCase'; // [ADDED] F5
import type { IStorageService } from '@services/domain/storage/IStorageService';
import { CreateGuestUserUseCase } from '@services/domain/user/CreateGuestUserUseCase';
import type { IProfilePhotoService } from '@services/domain/user/IProfilePhotoService'; // [ADDED] F7 pass 2
import { UpdateProfileUseCase } from '@services/domain/user/UpdateProfileUseCase'; // [ADDED] F7
import { FirebaseAnonymousAuthService } from '@services/infra/auth/FirebaseAnonymousAuthService'; // [ADDED] Anonymous Auth
import { SentryCrashReporter } from '@services/infra/crash/SentryCrashReporter'; // [ADDED]
import { NominatimGeocodeService } from '@services/infra/geocode/NominatimGeocodeService'; // [ADDED]
import { RNGeolocationService } from '@services/infra/geolocation/RNGeolocationService'; // [ADDED]
import { ImagePickerProfilePhotoService } from '@services/infra/media/ImagePickerProfilePhotoService'; // [ADDED] F7 pass 2
import { OverpassPOIService } from '@services/infra/poi/OverpassPOIService'; // [ADDED]
import { FirebaseRealtimeService } from '@services/infra/realtime/FirebaseRealtimeService'; // [ADDED] F4
import { FirebaseSessionShareService } from '@services/infra/realtime/FirebaseSessionShareService'; // [ADDED] F5
import { KeychainBiometricService } from '@services/infra/security/KeychainBiometricService'; // [ADDED] F8
import { MMKVStorageService } from '@services/infra/storage/MMKVStorageService';
import { createZustandMMKVAdapter } from '@services/infra/storage/zustand-mmkv-adapter';
import { createQueryClient } from './queryClient'; // [ADDED]

/**
 * Dependency injection container interface.
 */
export interface Container {
  /** Persistent storage service */
  storage: IStorageService;
  /** Zustand ↔ MMKV adapter for the persist middleware */
  zustandStorage: ReturnType<typeof createZustandMMKVAdapter>;
  /** Guest user creation use case */
  createGuestUserUseCase: CreateGuestUserUseCase;
  /** Crash reporter (Sentry) */ // [ADDED]
  crashReporter: ICrashReporter; // [ADDED]
  /** Geocoding service (Nominatim) */ // [ADDED]
  geocodeService: IGeocodeService; // [ADDED]
  /** Address search use case */ // [ADDED]
  searchAddressUseCase: SearchAddressUseCase; // [ADDED]
  /** TanStack Query QueryClient */ // [ADDED]
  queryClient: QueryClient; // [ADDED]
  /** Native geolocation service */ // [ADDED]
  geolocationService: IGeolocationService; // [ADDED]
  /** Get current location use case */ // [ADDED]
  getCurrentLocationUseCase: GetCurrentLocationUseCase; // [ADDED]
  /** Midpoint calculation use case (centroid + radius) */ // [ADDED]
  calculateMidpointUseCase: CalculateMidpointUseCase; // [ADDED]
  /** POI search service (Overpass) */ // [ADDED]
  poiService: IPOIService; // [ADDED]
  /** POI search use case */ // [ADDED]
  searchPOIUseCase: SearchPOIUseCase; // [ADDED]
  /** Profile update use case (name + avatar) */ // [ADDED] F7
  updateProfileUseCase: UpdateProfileUseCase; // [ADDED] F7
  /** Profile photo service (picker + FileSystem) */ // [ADDED] F7 pass 2
  profilePhotoService: IProfilePhotoService; // [ADDED] F7 pass 2
  /**
   * Anonymous identity for the shared backend (Firebase Auth, lazy sign-in: only the sharing and
   * real-time adapters call it, never the app startup)
   */ // [ADDED] Anonymous Auth
  anonymousAuthService: IAnonymousAuthService; // [ADDED] Anonymous Auth
  /** Real-time service (Firebase Realtime Database) */ // [ADDED] F4
  realtimeService: IRealtimeService; // [ADDED] F4
  /** Real-time participant tracking use case */ // [ADDED] F4
  trackParticipantsUseCase: TrackParticipantsUseCase; // [ADDED] F4
  /** Session sharing service (Firebase RTDB) */ // [ADDED] F5
  sessionShareService: ISessionShareService; // [ADDED] F5
  /** Shared session publication use case */ // [ADDED] F5
  shareSessionUseCase: ShareSessionUseCase; // [ADDED] F5
  /** Shared session join use case */ // [ADDED] F5
  joinSessionUseCase: JoinSessionUseCase; // [ADDED] F5
  /** Biometric service (Face ID / Touch ID, react-native-keychain) */ // [ADDED] F8
  biometricService: IBiometricService; // [ADDED] F8
}

let containerInstance: Container | null = null;

/**
 * Initializes the container with the MMKV encryption key.
 * Must be called ONCE at app startup, after getEncryptionKey().
 *
 * @param encryptionKey - MMKV encryption key
 * @returns The initialized container
 */
export const initContainer = (encryptionKey: string): Container => {
  if (containerInstance) {
    return containerInstance;
  }

  const mmkv = createMMKV({
    id: 'mivro-storage', // [MODIFIED] MidPoint → Mivro
    encryptionKey,
  });

  const storage = new MMKVStorageService(mmkv);
  const zustandStorage = createZustandMMKVAdapter(storage);

  // [ADDED] Sentry crash reporter — init BEFORE the rest of the container
  const crashReporter = new SentryCrashReporter();
  crashReporter.init();

  // [ADDED] Geocoding
  const geocodeService = new NominatimGeocodeService(crashReporter);
  const searchAddressUseCase = new SearchAddressUseCase(geocodeService);

  // [ADDED] Geolocation
  const geolocationService = new RNGeolocationService(crashReporter);
  const getCurrentLocationUseCase = new GetCurrentLocationUseCase(
    geolocationService,
    geocodeService,
  );

  // [ADDED] POI service
  const poiService = new OverpassPOIService(crashReporter);
  const searchPOIUseCase = new SearchPOIUseCase(poiService);

  // [ADDED] Anonymous Auth — one instance shared by the two RTDB adapters, so that a single
  // sign-in is ever in flight. Constructing it does NOT sign in (lazy: first database access).
  // ⚠️ Swap provider = replace FirebaseAnonymousAuthService with another adapter here.
  const anonymousAuthService = new FirebaseAnonymousAuthService(crashReporter);

  // [ADDED] F4 — Real time (Firebase Realtime Database)
  // ⚠️ Swap provider = replace FirebaseRealtimeService with another adapter here.
  // [MODIFIED] Anonymous Auth — receives the identity service.
  const realtimeService = new FirebaseRealtimeService(anonymousAuthService, crashReporter);
  const trackParticipantsUseCase = new TrackParticipantsUseCase(realtimeService);

  // [ADDED] F5 — Collaborative session sharing (Firebase RTDB)
  // ⚠️ Swap provider = replace FirebaseSessionShareService with another adapter here.
  // [MODIFIED] Anonymous Auth — receives the identity service.
  const sessionShareService = new FirebaseSessionShareService(anonymousAuthService, crashReporter);
  const calculateMidpointUseCase = new CalculateMidpointUseCase();
  const shareSessionUseCase = new ShareSessionUseCase(sessionShareService);
  const joinSessionUseCase = new JoinSessionUseCase(sessionShareService, calculateMidpointUseCase);

  // [ADDED] F8 — Biometrics (Face ID / Touch ID via react-native-keychain)
  // ⚠️ Swap provider = replace KeychainBiometricService with another adapter here.
  const biometricService = new KeychainBiometricService(crashReporter);

  // [ADDED] TanStack Query
  const queryClient = createQueryClient();

  containerInstance = {
    storage,
    zustandStorage,
    createGuestUserUseCase: new CreateGuestUserUseCase(),
    crashReporter, // [ADDED]
    geocodeService, // [ADDED]
    searchAddressUseCase, // [ADDED]
    queryClient, // [ADDED]
    geolocationService, // [ADDED]
    getCurrentLocationUseCase, // [ADDED]
    calculateMidpointUseCase, // [ADDED] [MODIFIED] F5 — reused by joinSessionUseCase
    poiService, // [ADDED]
    searchPOIUseCase, // [ADDED]
    updateProfileUseCase: new UpdateProfileUseCase(), // [ADDED] F7
    profilePhotoService: new ImagePickerProfilePhotoService(crashReporter), // [ADDED] F7 pass 2
    anonymousAuthService, // [ADDED] Anonymous Auth
    realtimeService, // [ADDED] F4
    trackParticipantsUseCase, // [ADDED] F4
    sessionShareService, // [ADDED] F5
    shareSessionUseCase, // [ADDED] F5
    joinSessionUseCase, // [ADDED] F5
    biometricService, // [ADDED] F8
  };

  console.log(
    `[INFO][serviceContainer][initContainer][?][${new Date().toISOString().slice(11, 19)}] ` +
      'DI container initialized',
  );

  return containerInstance;
};

/**
 * Retrieves the container. Only use after initContainer().
 *
 * @returns The container
 * @throws Error if the container has not been initialized
 */
export const getContainer = (): Container => {
  if (!containerInstance) {
    throw new Error('Container not initialized. Call initContainer() first.');
  }
  return containerInstance;
};
