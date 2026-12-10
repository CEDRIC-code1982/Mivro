/**
 * @file container.test.ts
 * @description Unit tests for the dependency injection container.
 *
 * @module services/serviceContainer.test
 */

// [ADDED] Anonymous Auth: the container builds FirebaseAnonymousAuthService, which imports
// @react-native-firebase/auth (ESM, native module unavailable in Jest). File-scoped mock: no
// global mock in jest.setup.js. Building the container never signs in (lazy sign-in), so the
// stubs are never called here.
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(),
  signInAnonymously: jest.fn(),
}));

// [ADDED] DI container unit tests

describe('DI Container', () => {
  // Reset module state between tests to get fresh containerInstance
  beforeEach(() => {
    jest.resetModules();
  });

  it('getContainer throws if not initialized', () => {
    const { getContainer } =
      require('@services/serviceContainer') as typeof import('@services/serviceContainer');

    expect(() => getContainer()).toThrow('Container not initialized. Call initContainer() first.');
  });

  it('initContainer returns a container with all dependencies', () => {
    const { initContainer } =
      require('@services/serviceContainer') as typeof import('@services/serviceContainer');

    const container = initContainer('test-encryption-key');

    expect(container).toBeDefined();
    expect(container.storage).toBeDefined();
    expect(container.zustandStorage).toBeDefined();
    expect(container.createGuestUserUseCase).toBeDefined();
    expect(container.crashReporter).toBeDefined(); // [ADDED]
    expect(container.geocodeService).toBeDefined(); // [ADDED]
    expect(container.searchAddressUseCase).toBeDefined(); // [ADDED]
    expect(container.queryClient).toBeDefined(); // [ADDED]
    expect(container.geolocationService).toBeDefined(); // [ADDED]
    expect(container.getCurrentLocationUseCase).toBeDefined(); // [ADDED]
    expect(container.calculateMidpointUseCase).toBeDefined(); // [ADDED]
  });

  it('getContainer returns the container after initialization', () => {
    const { initContainer, getContainer } =
      require('@services/serviceContainer') as typeof import('@services/serviceContainer');

    initContainer('test-encryption-key');
    const container = getContainer();

    expect(container).toBeDefined();
    expect(container.storage).toBeDefined();
  });

  it('initContainer returns the same instance on second call', () => {
    const { initContainer } =
      require('@services/serviceContainer') as typeof import('@services/serviceContainer');

    const first = initContainer('test-encryption-key');
    const second = initContainer('different-key');

    expect(first).toBe(second);
  });

  it('container.createGuestUserUseCase creates a valid guest', () => {
    const { initContainer } =
      require('@services/serviceContainer') as typeof import('@services/serviceContainer');

    const container = initContainer('test-encryption-key');
    const guest = container.createGuestUserUseCase.execute();

    expect(guest.type).toBe('guest');
    expect(guest.id).toBeTruthy();
    expect(guest.displayName).toBeTruthy();
  });

  // ─── Lazy sign-in (Anonymous Auth) ────────────────────────
  describe('anonymous identity', () => {
    /**
     * Requires the container and the auth seams from the same fresh module registry.
     *
     * @returns The container module, the mocked SDK functions and the adapter class
     */
    const loadFresh = (): {
      initContainer: typeof import('@services/serviceContainer').initContainer;
      getAuth: jest.Mock;
      signInAnonymously: jest.Mock;
      AuthService: typeof import('@services/infra/auth/FirebaseAnonymousAuthService').FirebaseAnonymousAuthService;
    } => {
      const { initContainer } =
        require('@services/serviceContainer') as typeof import('@services/serviceContainer');
      const sdk = require('@react-native-firebase/auth') as {
        getAuth: jest.Mock;
        signInAnonymously: jest.Mock;
      };
      const { FirebaseAnonymousAuthService } =
        require('@services/infra/auth/FirebaseAnonymousAuthService') as typeof import('@services/infra/auth/FirebaseAnonymousAuthService');
      return {
        initContainer,
        getAuth: sdk.getAuth,
        signInAnonymously: sdk.signInAnonymously,
        AuthService: FirebaseAnonymousAuthService,
      };
    };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('exposes the anonymous identity service', () => {
      const { initContainer, AuthService } = loadFresh();

      expect(initContainer('test-encryption-key').anonymousAuthService).toBeInstanceOf(AuthService);
    });

    it('does not sign in while the container is built (lazy sign-in)', () => {
      const { initContainer, getAuth, signInAnonymously, AuthService } = loadFresh();
      const ensureSpy = jest.spyOn(AuthService.prototype, 'ensureSignedIn');

      initContainer('test-encryption-key');

      expect(ensureSpy).not.toHaveBeenCalled();
      expect(getAuth).not.toHaveBeenCalled();
      expect(signInAnonymously).not.toHaveBeenCalled();
    });

    it('shares one identity instance between the sharing and real-time adapters', async () => {
      const { initContainer, AuthService } = loadFresh();
      const callers: unknown[] = [];
      jest.spyOn(console, 'error').mockImplementation();
      jest.spyOn(console, 'warn').mockImplementation();
      jest
        .spyOn(AuthService.prototype, 'ensureSignedIn')
        .mockImplementation(function (this: unknown) {
          callers.push(this);
          return Promise.reject(new Error('sign-in stub'));
        });
      const container = initContainer('test-encryption-key');

      await container.sessionShareService.removeMember('session-001', 'member-001');
      await expect(
        container.realtimeService.leaveSession('session-001', 'participant-001'),
      ).rejects.toBeDefined();

      expect(callers).toEqual([container.anonymousAuthService, container.anonymousAuthService]);
    });
  });

  it('container.zustandStorage implements StateStorage interface', () => {
    const { initContainer } =
      require('@services/serviceContainer') as typeof import('@services/serviceContainer');

    const container = initContainer('test-encryption-key');

    expect(typeof container.zustandStorage.getItem).toBe('function');
    expect(typeof container.zustandStorage.setItem).toBe('function');
    expect(typeof container.zustandStorage.removeItem).toBe('function');
  });
});
