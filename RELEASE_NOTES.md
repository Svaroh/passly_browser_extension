# v6.1.33
Passly 6.1.33 restores fingerprint login on the Passly login page on Linux and sends fingerprint login from the QuickAccess popup on Linux straight to the Passly login page.

### Fixed
- **Linux Fingerprint Login on the Login Page:** On desktop Linux, fingerprint WebAuthn from extension documents (popup, login / recover iframes) is again always handed over to the Passly HTTPS page, which 6.1.32 had broken. macOS and Windows are unchanged.
- **AES Key Origin:** Unlocks whose local AES key lives in the IndexedDB of the Passly page are relayed to the page instead of failing after the fingerprint was read.

### Changed
- **Linux QuickAccess:** The "Вхід по відбитку пальця" button opens `<trusted domain>/auth/login`, which starts the fingerprint login automatically.

# v6.1.32
Passly 6.1.32 brings Touch ID to the fingerprint login button on the Passly login page, where Chrome showed the "Use a phone or tablet" / "USB security key" dialog twice.

### Fixed
- **Fingerprint Login in the Login Page Iframe:** Together with Passly Styleguide 6.1.7, which delegates WebAuthn to the extension origin of the login, recover and account recovery iframes, these iframes now unlock locally like the QuickAccess popup instead of relaying to the HTTPS page, which cannot use credentials bound to the extension. Frames without the delegation keep the page relay.
- **No Second Prompt After Cancel:** Cancelling the fingerprint prompt no longer opens another one on the Passly page; the page relay is only used when WebAuthn cannot run in the extension document at all.

# v6.1.31
Passly 6.1.31 fixes fingerprint (Touch ID) login in the Chrome Web Store build, where Chrome offered only "Use a phone or tablet" / "USB security key" instead of reading the fingerprint.

### Fixed
- **Fingerprint Login RP ID Mismatch:** If the browser refused the Passly domain as WebAuthn RP ID during enrollment (or the first prompt was dismissed), the credential was created for the extension origin while the configuration recorded the Passly domain, so Chrome could not find it at unlock time. Enrollment now records the RP ID the credential really belongs to (`rp_id_verified`), and unlock asks for exactly that RP ID. The extension origin differs per installation, which is why the store build was affected while the unpacked DEV build worked.
- **Self-Healing Existing Configurations:** For configurations created before 6.1.31 the extension-origin fallback is kept; after the first successful unlock the real RP ID is stored, so following unlocks go straight to Touch ID.
- **No Duplicate Prompts:** Cancelling the fingerprint prompt no longer triggers a second prompt for the same RP ID, and extension-origin configurations are not delegated to the Passly page.

# v6.1.30
Passly 6.1.30 adds BrowserStack cloud and local cross-platform test coverage for fingerprint (biometric) login across all testable variants, with macOS expected to fully pass and Linux known issues reported explicitly.

### Added
- **BrowserStack Fingerprint / Biometric Login Suite:** New cloud runner (`server-infra/e2e/browserstack/run-browserstack-biometric.js`) verifies the WebAuthn fingerprint-login foundation on the Passly DEV origin across all variants: healthcheck + login render, secure context + WebAuthn API, platform authenticator detection (UVPAA), WebAuthn `create`/`get` reachability, embedded-iframe Permissions-Policy readiness, and repeat-call stability. Cloud machines have no user present to complete a biometric verification and the runner attaches no virtual authenticator, so the create/get variants prove reachability and browser stability rather than a functional enrollment/unlock; a pending call, a graceful rejection, or a completion all count as PASS. A real create→get round trip is verified by the local macOS matrix with a CDP virtual authenticator. BrowserStack has no Linux desktop, so `--platform=linux` is reported as SKIPPED with a pointer to the local matrix. Missing BrowserStack credentials now exit non-zero instead of reporting a false pass.
- **Local Biometric Cross-Platform Matrix:** `e2e/biometric-matrix.e2e.js` runs the full fingerprint flow (real Chrome + CDP virtual platform authenticator) on the current machine. macOS must fully pass; Linux/Windows known issues are reported and tolerated unless `--strict`. `--platform` is validated against the host OS, and the suite now separates environment/setup failures (exit 2, tolerated on Linux/Windows) from genuine test regressions (exit 1, fatal everywhere).
- **Cross-Platform Matrix Integration:** The platform matrix now runs fingerprint-login validation per platform (Linux → local known-issues mode; Windows/macOS → BrowserStack cloud; macOS → additionally local full flow). The local biometric step only runs when the host OS matches the platform being validated.
- **npm scripts:** `test:e2e:biometric:mac`, `test:e2e:biometric:linux`, `test:e2e:biometric:platforms`, `test:e2e:browserstack:biometric`, `test:e2e:browserstack:biometric:mac`, `test:e2e:browserstack:biometric:windows`.

### Fixed
- **BrowserStack Runner Honours `--platform`:** The cross-platform matrix passes `--platform=mac|windows` to the BrowserStack runner, which previously ignored it and always launched macOS Sonoma. It now maps the argument to the correct capabilities (macOS Sonoma / Windows 11).
- **Biometric E2E Test Fidelity & Honest Scoping (`scripts/test-biometric-e2e.js`):** The local fingerprint-login E2E no longer masks issues. WebAuthn assertions run in a CDP isolated world (where the provider's MAIN-world patch does not apply), so TEST 1/2 report the true UVPAA value. The MV3 passkey provider is suspended for those assertions via its storage kill switch — the same production path a user toggling the setting takes — which stops the offscreen keepalive and detaches the proxy together, so nothing re-attaches the proxy mid-test (the previous raw `detach()` let the 20s keepalive silently re-attach it). A failed suspension aborts the run, and the provider is re-enabled before TEST 6-9 so the TEST 9 origin safeguard runs in the normal production state. QuickAccess UI tests (TEST 7/8/9) require a configured account and are skipped with an explicit message on a fresh profile instead of failing on a dead tab.

# v6.1.29
Passly 6.1.29 delivers comprehensive security hardening for the Chromium MV3 passkey provider, aligns artifact packaging and user-visible manifests with the Passly identity, and removes unused `webNavigation` permissions for least-privilege compliance.

### Changed
- **Branding Alignment:** Renamed output artifact archives from `passbolt-${version}.zip` to `passly-${version}.zip` in webpack configs across all platforms. Updated extension action titles to "Passly Quickaccess" and shortcut command descriptions to "Open Passly in a new tab!".

### Removed
- **Unused `webNavigation` Permission:** Removed `webNavigation` from Chromium MV3, Chromium MV2, and Firefox manifests. In these targets, top-level navigation detection is handled by `tabs.onUpdated` (`TabService`). Safari continues to declare the permission where `browser.webNavigation.onCompleted` is actively used.

### Fixed
- **Passkey Provider Hardening, RP ID Authorization & Consent Protection:**
  - **Suppress Dummy Probe Modals (":invalid:"):** Prevented Passly from intercepting malformed background WebAuthn probe requests (such as `rpId: ":invalid:"` fired by AliExpress). Probe calls are delegated cleanly to native browser WebAuthn without showing popups or throwing failed vault lookup warnings.
  - **Canonical Effective RP ID Validation & PSL Enforcement in Service Worker:** Content fallback requests resolve the canonical effective RP ID (via `parseRequestDetails` and `getRpId`/`getRequestRpId`) and validate it against the verified sender origin and Public Suffix List via `tldts`. Parameter spoofing vectors (`rp.id` vs `rpId` precedence, `rp_id`, nested `publicKey.rpId`) and bare public suffixes (`co.uk`, `github.io`, etc.) are blocked with `unauthorized-rp-id` and sanitized before any vault interaction.
  - **Single-Use Bound Consent Ticket:** The content script bridge issues a cryptographically random, single-use consent ticket strictly binding the operation, resolved RP ID, and challenge. Direct requests to create or retrieve credentials without a valid matching consent ticket are rejected with `NotAllowedError`.
  - **Resolved Suspension Collision for Content Requests:** Removed `_suspendCount` skip checks from content script fallback handling so user-confirmed vault requests are never blocked when background conditional WebAuthn or native fallbacks hold a temporary proxy suspension.
  - **Full Lifecycle Abort & Timeout Handling:** Honored `signal.aborted` and `TimeoutError` from `AbortSignal.timeout()` in the passkey confirmation dialog, ensuring expired or aborted requests immediately dismiss the dialog and reject without blocking the page on pending vault responses.
  - **Dialog Host Encapsulation & Clickjacking Protection:** Removed predictable CSS selectors and enforced inline `!important` encapsulation styles on the host element. Integrated `MutationObserver` to immediately tear down the dialog if the host is removed from the DOM or if host styling (e.g. `opacity: 0`, `display: none`) is tampered with by page scripts.
  - **Safety Focus on Cancel Button:** Focused the Cancel button by default upon opening to prevent accidental authorization if the user presses Enter while typing.
  - **Multilingual Localization:** Provided complete, native localized copy across all supported extension languages (Ukrainian, French, German, Spanish, Italian, Dutch, Polish, Portuguese, Russian, Japanese, English).
  - **Subframe & Cooldown Protection:** Suppressed popups in undersized iframes (`< 320x200 px`) and enforced a 6-second dismissal cooldown after explicit user cancelation. Concurrent requests to the same page are delegated to native WebAuthn to prevent multiple internal Passly confirmation dialogs from appearing simultaneously.

# v6.1.21
Passly 6.1.21 fixes Touch ID / biometric enrollment on Chrome login iframes, suppresses expected unauthenticated `Authentication is required to continue` console errors in background sync controllers, and hardens Linux E2E extension loading.

### Fixed
- **Touch ID / Biometric Enrollment on Login:** Delegated WebAuthn `createConfiguration`, `unlock`, and `isAvailable` calls from embedded `chrome-extension://` iframes (`passbolt-iframe-login.html`, `passbolt-iframe-recover.html`, `passbolt-iframe-account-recovery.html`) to the top-level Passly HTTPS origin (`passbolt.biometric-auth.create-configuration-in-page`), resolving silent `NotAllowedError` Permissions Policy failures that prevented the Touch ID enrollment prompt from appearing. Added fallback delegation for top-level extension pages and included offline login (`passbolt.auth.login-offline`) in QuickAccess biometric enrollment.
- **Eliminate `Authentication is required to continue` Console Errors:** Added `isExpectedControllerError` / `safePortEmit` guards to local-storage refresh controllers (`ResourceUpdateLocalStorageController`, folders, groups, users, roles, active session, and site settings) so unauthenticated 401/403 responses do not spam `console.error` in the MV3 Service Worker.
- **Real MV3 Extension Verification in E2E Tests:** Updated `e2e/common/platform-chrome.js` to prefer Chromium / Chrome for Testing on Linux so `--load-extension` actually loads Passly's `serviceWorker/serviceWorker.js` and `offscreens/offscreen.html`, and updated `e2e/first-load.e2e.js` to explicitly audit both targets and reject `ERR_FILE_NOT_FOUND`.

# v6.1.20
Passly 6.1.20 introduces cross-platform E2E test suites for Windows, Linux & MAC, integrates automated multi-platform BrowserStack verification, and adds portable cross-platform browser detection with strict zero-console-error assertions across all environments.

### Added
- **Cross-Platform Matrix Test Suite (`e2e/cross-platform-matrix.e2e.js`):** Unified test runner orchestrating E2E verification across Windows, Linux & MAC platforms (`npm run test:e2e:linux`, `npm run test:e2e:windows`, `npm run test:e2e:mac`, `npm run test:e2e:platforms`).
- **BrowserStack Cloud Multi-Platform Runner (`server-infra/e2e/browserstack/run-browserstack-web.js`):** Support for executing automated cloud verification sessions across Windows (Windows 11 / Chrome), MAC (macOS Sonoma / Chrome), and Linux (native headless Chrome / CDP), with flag support (`--platform=windows|mac|linux|all`).
- **Cross-Platform Chrome Executable Resolution (`e2e/common/platform-chrome.js`):** Automated detection of Chrome / Chromium binaries across Linux, macOS (`darwin`), and Windows (`win32`).
- **Strict Zero Console Error Assertions Across All Platforms:** Each platform verifies backend healthcheck, login, and application shell with strict assertion of zero console errors and unhandled exceptions (`errors.length === 0`), failing immediately if any error is encountered.

# v6.1.19
Passly 6.1.19 eliminates console errors and unhandled exceptions on first load, adds a dedicated First Load E2E test suite, and enforces strict zero-console-error assertions across all E2E test suites in local and BrowserStack runners.

### Fixed
- **Metadata Decryption Error Suppression on First Load:** In `DecryptMetadataService`, passed options into `decryptAllFromForeignModelsWithSessionKeys`, suppressed `Logger.error` when session keys cannot be decrypted because user passphrase is required (`UserPassphraseRequiredError`), and gracefully caught missing passphrases in `decryptAllFromForeignModelsWithUserKey` when `ignoreDecryptionError: true`.
- **Clean Error Handling in `handleError`:** Avoided calling `Logger.error` when `options.ignoreDecryptionError` is explicitly requested.
- **Native Fetch Offscreen Fallback Logging:** In `RequestFetchOffscreenService`, downgraded the fallback log from `console.error` to `console.debug` to prevent transparent MV3 offscreen fetch fallback from generating alarming console error messages.
- **Disconnected Port Guard:** In `SyncNowController` and `GetPassphraseService`, added port connectivity checks (`port?.isConnected()`) prior to requesting passphrases, returning `SyncResult.SKIPPED` and throwing `UserAbortsOperationError` cleanly when disconnected rather than logging unhandled `console.error` exceptions.
- **Passkey Dialog Closed Resilience:** In `PasskeyWebAuthenticationProxyService`, suppressed `console.warn` when passkey requests are aborted or dialog is closed (`NotAllowedError` / `AbortError`).

### Added
- **First Load E2E Test Suite (`e2e/first-load.e2e.js`):** Comprehensive end-to-end test verifying first launch under a clean profile, multi-target CDP auditing (Page, Service Worker, Workspace, QuickAccess), and asserting zero console errors across all targets.
- **Strict Console Error Assertions Across All E2E Suites:** All E2E suites (`first-load.e2e.js`, `offline-vault.e2e.js`, `style-verification.e2e.js`, `delta-sync.e2e.js`, `test-offline-service-worker.js`) fail if any console errors or uncaught exceptions are detected.
- **Server-Infra BrowserStack & Portability Fixes:** Resolved hardcoded macOS file paths across `server-infra` E2E scripts and validated successful execution on BrowserStack Automate cloud runner.

# v6.1.18
Passly 6.1.18 hardens delta synchronization fault tolerance, resolves all PR #54 second-round review blockers, and fixes offline resource replication and metadata key decryption.

### Fixed
- **OPFS Secret Persistence:** Fixed `TypeError` on non-existent `getAll()` by invoking `offlineResourcesOPFSStorage.get()` to accurately identify cached offline resources before persisting incoming secret upserts.
- **Metadata Keys Decryption & Persistence Pipeline:** Decrypted incoming `metadata_keys` before resource upserts via `DecryptMetadataPrivateKeysService`, persisting decrypted keys into `MetadataKeysSessionStorage` and encrypted keys into `MetadataKeyOPFSStorage`.
- **Epoch Change Cursor Recovery & Monotonicity:** Allowed stored cursor to reset and lower monotonically upon server database epoch changes or explicit reset flags, preventing stale cursor persistence after database restore. Added non-finite value protection (`Number.isFinite`).
- **Offline Policy Consistency:** Mirrored legacy offline tagging default: when no resources are explicitly tagged for offline use, the full vault is retained offline rather than an empty set.
- **Distinguish SKIPPED from FAILURE in Fallback Policy:** Returned cached local collections on `SyncResult.SKIPPED` (active backoff, offline network, or concurrent lock) without triggering costly full refresh fallbacks.
- **Manifest Reconciliation Integrity:** Added `filterByResourceTypes` to prevent unsupported resource types from being written locally, and returned accurate `repairedIds` matching `repairedCount`.
- **Bootstrap Pagination Guard:** Enforced `maxPages = 500` pagination ceiling in `BootstrapStrategy` symmetric with `DeltaSyncStrategy`.
- **SyncEngine Encapsulation & Meta Caching:** Added `SyncEngine.seedBaselineCursor()` and cached `getMeta()` responses for the reconciliation interval (1 hour) to eliminate redundant round trips.

# v6.1.17
Passly 6.1.17 hardens delta synchronization fault tolerance, addresses all PR #54 code review blockers, and ensures strict adherence to offline resource security and backoff policies.

### Fixed
- **HTTP 410 Gone Detection:** Robust `410 Gone` error detection checking `error?.data?.code === 410`, `error?.data?.header?.status === 410`, and API error message strings in `DeltaSyncStrategy`, ensuring reliable recovery and fallback to bootstrap on cursor expiration without loop failure.
- **Graceful Fallback to Full Refresh on Delta Sync Failure:** Restored transparent legacy full refresh fallback in `FindAndUpdateResourcesLocalStorageService` when `SyncEngine.sync()` returns `status !== SUCCESS` (such as HTTP 404 or transient network errors during delta sync).
- **Baseline Seeding Watermark Probe:** Fixed full baseline re-import replay by querying current watermark via lightweight probe `getBootstrap(1, 1)` to initialize cursor monotonically without replaying the entire historical change log.
- **ResourceTypeLocalStorage API Alignment:** Replaced non-existent `.get()` / `.set()` with proper `.getData()` / `.setData()` methods on `ResourceTypeLocalStorage` in `ChangesApplier`.
- **Atomic Bootstrap Pinned Cursor Persistence:** Passed `cursor: null` across intermediate pagination batches in `BootstrapStrategy` and atomically persist the `pinnedCursor` only upon completing the full bootstrap sequence.
- **Pending Undecrypted Resources Tracking:** Registered undecrypted v5 resource IDs (`!resource.isMetadataDecrypted()`) into `SyncStateLocalStorage.pendingResourceIds` for lazy recovery and deferred re-decryption once the master secret is available.
- **Server Database Epoch Invalidation:** Detected server epoch changes (`serverEpoch !== syncState.epoch`) via `getMeta()` in `SyncEngine`, immediately triggering recovery bootstrap and resetting local sync state.
- **Passphrase Prompt & Invalidation Workflow:** Handled `UserPassphraseRequiredError` in `SyncNowController` by explicitly prompting the user via `GetPassphraseService` and triggering a re-authenticated manual sync. Removed unauthorized 60-second in-memory passphrase caching from `PassphraseStorageService`.
- **Strict OPFS Offline Access Filtering:** Enforced `filterByOffline()` and `hasOfflineAccess()` checks on resources prior to OPFS persistence in `ChangesApplier`, strictly encrypting and storing secrets only for designated offline resources.
- **Multi-Account Concurrency Lock per Account ID:** Switched `SyncEngine` from instance-level lock to shared static mutex Map (`SyncEngine.locks`) keyed by `accountId`, preventing race conditions across concurrent sync triggers for the same user profile.
- **Full Missing and Divergent Resource Reconciliation:** Enhanced `ManifestReconciler` to compare server manifest items against local store: actively detects missing resources and divergent modification timestamps (`serverItem.modified !== local.modified`), fetching missing records in batches via `findAllByIdsForLocalStorage` and updating local cache.
- **Delta Sync Pagination Loop Guard:** Added `newCursor <= currentCursor` guard and capped pagination at `maxPages = 500` in `DeltaSyncStrategy` to eliminate infinite loops caused by non-advancing server cursors.
- **Elimination of Redundant Reconciliation on Baseline:** Prevented duplicate manifest reconciliation calls during initial baseline run using the `didReconcile` execution flag in `SyncEngine`.
- **Exponential Backoff Schedule:** Implemented Spec §6 standard exponential backoff delays (`[30s, 1m, 5m, 15m, 1h, 6h]`) in `SyncEngine` on consecutive sync failures, recording `lastFailureTimestamp` and bypassing backoff for explicit user-triggered manual syncs.
- **Protocol Entities & Hygiene:** Handled `deletions.resource_types` and `upserts.metadata_keys` in `ChangesApplier`, added `clone: true` to `FoldersCollection` instantiation, ensured cursor monotonicity via `Math.max()` in `SyncStateLocalStorage`, supported `FORCE_BOOTSTRAP` and `RECONCILE` triggers, and updated `test:e2e:all` script in `package.json`.

# v6.1.16
Passly 6.1.16 delivers dedicated End-to-End (E2E) testing coverage for the client-side delta synchronization engine and the strict data absence refresh policy.

### Added
- Dedicated Chromium E2E test suite `e2e/delta-sync.e2e.js`:
  - Validates live DEV backend protocol contracts (`/sync/meta.json`, `/sync/changes.json`, `/sync/manifest.json`, `/sync/bootstrap.json`).
  - Headless Chromium execution with unpacked extension loaded via CDP.
- Added `test:e2e:sync` and `test:e2e:all` npm scripts for automated continuous integration.

# v6.1.15
Passly 6.1.15 delivers the client-side incremental delta synchronization engine (`sync/1` wire protocol) and establishes the strict data absence refresh policy.

### Added
- Complete client-side implementation of the `sync/1` protocol consuming `/sync/changes.json`, `/sync/bootstrap.json`, `/sync/manifest.json`, and `/sync/meta.json`.
- `SyncApiService`: dedicated API layer for protocol metadata, delta pagination, pinned snapshot bootstrap, and compact manifest queries.
- `SyncStateLocalStorage`: persistent monotonic cursor (`seq`), server database epoch tracking, failure counters, and reconciliation timestamps.
- `ChangesApplier`: applying upserts and deletions across resources, secrets, folders, users, groups, and resource types with metadata decryption and OPFS synchronization.
- `DeltaSyncStrategy`: fast paginated incremental delta synchronization with transparent `410 Gone` recovery without local data loss.
- `BootstrapStrategy`: full snapshot bootstrap with pinned cursor consistency for cold-start initialization.
- `ManifestReconciler`: compact access revocation and deleted resource pruning against server manifest.
- `SyncEngine`: central orchestrator providing concurrency locking via `Lock`, offline skipping (`navigator.onLine`), and retry telemetry.
- Exposed `passbolt.sync.sync-now` and `passbolt.sync.get-status` port listeners via `SyncNowController`.

### Fixed
- **Strict Data Absence Refresh Policy:** Full synchronization is executed strictly only when local replica data is completely absent (first install / empty store).
- When local replica data is present, the extension performs fast incremental delta synchronization (`SyncEngine.sync(SyncTrigger.AUTO)`), eliminating prolonged UI blocking progress spinners and unnecessary multi-page full data re-downloads in `FindAndUpdateResourcesLocalStorage`.

# v6.1.14
Passly 6.1.14 resolves all GitHub Code Quality warnings in the E2E test suite.

### Fixed
- Cleaned up unused imports and variables (`https`, `CREDS_DIR`, `SERVER_INFRA_DIR`) in `e2e/style-verification.e2e.js`.
- Bound `PROD_DOMAIN` constant to production navigation calls in the dedicated E2E style verification suite.

# v6.1.13
Passly 6.1.13 resolves unused variables in offline exception catch blocks and adheres to strict linting rules.

### Fixed
- Fixed unused variable warnings in exception handlers across `FindSecretByResourceIdController`, `FindAndUpdateRbacsLocalStorageService`, `GetOrFindRbacService`, and `GetOrFindMeService`.
- Cleaned up lint rules to ensure zero warnings under `--max-warnings 0`.

# v6.1.12
Passly 6.1.12 fixes broken and reverted styling after offline reload, ensuring theme integrity (preventing unintended revert to white) and introduces a dedicated E2E style verification test.

### Fixed
- Prevented user settings and dark theme from resetting to default white on offline server sync failures in `AppInitController` and `UserSettings`.
- Ensured robust absolute extension URL generation in `stylesheet.js` so theme CSS files load reliably in all offline contexts.
- Eliminated whitespace gap in table view by expanding table width to 100% minimum container width.

### Added
- Dedicated E2E style and theme test suite (`npm run test:e2e:style`) testing CSS loading, OS dark mode emulation, computed style palette, and offline theme persistence on real Chrome via CDP.

# v6.1.11
Passly 6.1.11 resolves the issue where the vault turned white after loading or refreshing offline, ensuring seamless offline continuity on the trusted web domain.

### Fixed
- Fixed blank screen after offline load by keeping user authentication and RBAC context resilient against network failures.
- Ensured `AppBootstrapPagemod` correctly attaches to the web vault when offline with a local replica, eliminating unwanted redirects to `/auth/login`.
- Added resilient offline fallbacks in `GetOrFindRbacService` and `FindAndUpdateRbacLocalStorageService`.
- Protected local storage data from being cleared by background session check alarms during offline operation.

# v6.1.10
Passly 6.1.10 incorporates full E2E test coverage across all core vault operations (GPGAuth, secret decryption, password generator, clipboard management, offline replica resilience) and adds BrowserStack Automate cloud integration for cross-platform cloud testing.

### Fixed
- Added seamless offline OPFS and local storage fallback in `AutofillController` to prevent `PassboltServiceUnavailableError` when filling credentials without active network connection.
- Strengthened offline fallback across `FindSecretByResourceIdController`, `FindResourcesService`, and user session services.

### Added
- Comprehensive automated E2E test suite (`npm run test:e2e`) verifying DEV backend authentication, secret decryption, clipboard copy & flush, and offline resilience on real Chrome CDP.
- BrowserStack Automate cloud verification suite (`npm run test:e2e:browserstack`) verifying remote DEV backend connectivity and healthcheck.

# v6.1.9
Passly 6.1.9 incorporates automated E2E verification of Service Worker offline resilience, eliminating `ERR_INTERNET_DISCONNECTED` under real Google Chrome headless execution.

### Added
- Added `test:e2e:offline` script validating real Chrome Service Worker registration, Cache Storage population, and offline navigation under `Network.emulateNetworkConditions({ offline: true })`.

# v6.1.8
Passly 6.1.8 enables native offline PWA operation via Service Worker on the trusted website domain without redirecting user tabs to extension URLs (`chrome-extension://.../workspace.html`).

### Fixed
- Native offline website operation: eliminated intrusive automatic tab redirects to extension-hosted workspace URLs, allowing the website's Service Worker to serve the App Shell from local cache.
- Enable `AppBootstrapPagemod` to attach to the web vault on the trusted domain during offline sessions.
- Seamlessly transition unauthenticated offline navigations on the web vault to `/auth/login` on the same domain, allowing users to unlock via Touch ID / biometrics.
- Keep `OpenTrustedDomainTabService` opening the canonical domain rather than redirecting away to local extension files.

# v6.1.7
Passly 6.1.7 delivers an autonomous extension-hosted offline workspace and seamless offline routing. When accessing the Passly domain while offline, during network outages, or with broken DNS, the browser avoids the browser network error page and immediately opens the full-featured offline workspace.

### Fixed
- Autonomous extension-hosted workspace (`workspace.html`) and local sign-in (`signin.html`) allowing complete vault management, search, folder browsing, and credential copying offline.
- Added `VaultNavigationFallbackService` to intercept offline navigation failures (`ERR_INTERNET_DISCONNECTED`, DNS errors, network down) on the trusted domain, routing seamlessly to the offline workspace.
- Registered `workspace` and `signin` communication ports in `PortManager` to connect `App` and `Auth` pagemods without requiring remote server content scripts.
- Added boot diagnostics and visual offline indicator badge (`Offline - showing the data held on this device`).
- Ensured local sign-in automatically routes to the offline workspace upon successful biometric or passphrase unlock.

# v6.1.6
Passly 6.1.6 resolves the "worker id should be a valid uuid" runtime error for QuickAccess connections and restores direct website navigation without intrusive redirects.

### Fixed
- Fix TypeError: "The worker id should be a valid uuid" by recognizing QuickAccess port connections from tabs and detached windows in PortManager.
- Remove navigation error redirects to quickaccess.html so the website domain loads and operates offline autonomously.
- Restore direct trusted domain navigation in OpenTrustedDomainTabService.

# v6.1.4
Passly 6.1.4 enables direct Touch ID and fingerprint biometric unlock within Chrome extension popups without opening remote server tabs, and adds resilient offline vault login during server, network, or DNS outages.

### Fixed
- Enable native Touch ID / fingerprint biometric unlock directly inside Chrome extension popups and panels without opening external server tabs or closing the extension.
- Add seamless offline session fallback in AuthLoginController when unlocking with biometrics or passphrase during server, network, or DNS unavailability.
- Remove server connectivity blocks and manual passphrase prompts when fingerprint unlock is available.
- Provide fallback WebAuthn credential retrieval in extension contexts when relying party domain restrictions apply.

# v6.1.3
Passly 6.1.3 fixes QuickAccess vault navigation and resource deletion actions.

### Fixed
- Fix QuickAccess "View in the vault" and "Edit in the vault" buttons by adding `passbolt.tabs.open-vault-page` background handler and navigation controller.
- Fix QuickAccess "Delete" button by integrating scoped dialog styling for popup view and ensuring reliable resource ID resolution.

# v6.1.2
Passly 6.1.2 fixes Passkey interception by ensuring confirmation dialogs display by default, deferring vault unlocking, and supporting Oracle SSO multi-domain matching.

### Fixed
- Passkey confirmation dialog displays by default for WebAuthn get and create requests without silent background skips.
- Vault unlocking is deferred until after the user confirms passkey usage.
- Support Oracle SSO multi-domain ecosystem (oracle.com and oraclecloud.com) and resource URIs during passkey assertion matching.
- Reset passkey provider suspend count on user confirmation and add safety auto-resume timeout.
- Remove platform authenticator attachment early bypass on passkey creation.

# v6.1.1
Passly 6.1.1 fixes a QuickAccess password generator crash when generator settings are uninitialized.

### Fixed
- Fix TypeError: Cannot read properties of null (reading 'default_generator') when loading QuickAccess popup.
- Add fallback default generator settings and null safety to secret generator and password generator page.

# v6.1.0
Passly 6.1.0 introduces seamless offline mode, non-blocking QuickAccess rendering, biometric unlock for the master passphrase prompt, offline-first PassKey operations, and KDBX PassKey import/export.

### Added
- Seamless offline mode: fallback to local vault and offline login seamlessly when the server is unreachable without interruption.
- Non-blocking QuickAccess: popup renders immediately from cached storage without waiting for background session sync.
- Biometric unlock: biometric authentication support in the passphrase prompt dialog.
- PassKey offline-first support: perform passkey assertions and operations offline with local credentials and zero API latency.
- PassKey import and export in KDBX (KeePass) databases.
- Fallback to native WebAuthn when no matching passkey is found or creation options are unsupported.
- Cross-platform biometric security keys support and origin delegation.
- Byte-level credential ID matching with hex and TypedArray descriptor fallbacks.
- Trash restore and permanent deletion actions in workspace context.
- Ukrainian localization (`uk-UA`) for offline interface, connection status, and login states.

### Changed
- Update extension version to 6.1.0 across all browser targets and package manifests.
- Modernize build tooling and dependencies to upstream v5.16.1.
- Retain cached resources across browser restarts in local storage and OPFS.
- Eliminate background API delays for passkey operations by filtering candidates by Relying Party domain before decryption.

### Fixed
- Fix trash filter routing and search operations in workspace view.
- Fix resource editing action when invoked from URL query parameters.
- Fix OPFS encrypted resource snapshotting and suppress spurious background passphrase prompts.
- Fix quickaccess initialization crashes and race conditions.
- Fix passkey signature DER format conversions.

# v6.0.0
Passly 6.0.0 introduces PassKey support and ships the current Passly-branded browser extension builds.

### Added
- Add PassKey support for Chromium MV3, including the provider bridge, WebAuthn proxy flow, offscreen keep-alive handling, and vault resource helpers.
- Add QuickAccess vault editing and standalone password generator improvements.

### Changed
- Rebrand the browser extension UI, icons, logos, and build artifacts to Passly.
- Update the extension version to 6.0.0 across package metadata and all browser manifests.

### Fixed
- Improve browser first-login import behavior when an existing server session is present.
- Translate browser first-login import errors in the mobile transfer entrypoint.
- Apply dependency and CI maintenance updates, including security-related dependency bumps.

# v5.16.1
Passbolt 5.16.1 fixes an issue on Safari where copy and paste could stop working due to conflicts with other extensions.

## Changelogs
### Fixed
- PB-53792 - Copy/pasting issues on Safari
