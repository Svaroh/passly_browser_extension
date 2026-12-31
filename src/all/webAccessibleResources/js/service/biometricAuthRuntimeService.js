/**
 * Passbolt ~ Open source password manager for teams
 * Copyright (c) Passbolt SA (https://www.passbolt.com)
 *
 * Licensed under GNU Affero General Public License version 3 of the or any later version.
 * For full copyright and license information, please see the LICENSE.txt
 * Redistributions of files must retain the above copyright notice.
 *
 * @copyright     Copyright (c) Passbolt SA (https://www.passbolt.com)
 * @license       https://opensource.org/licenses/AGPL-3.0 AGPL License
 * @link          https://www.passbolt.com Passbolt(tm)
 */

import BiometricAuthClientService from "./biometricAuthClientService";
import {
  PASSKEY_PROVIDER_ENABLED_STORAGE_KEY,
  PASSKEY_PROVIDER_MESSAGES,
} from "../../../passkey/passkeyProviderConstants";

const SAVE_VERIFIED_RP_ID_TIMEOUT = 2000;

class BiometricAuthRuntimeService {
  /**
   * Returns whether WebAuthn needs to be delegated to the Passbolt HTTPS page.
   * Firefox extension pages cannot use WebAuthn at all. On desktop Linux fingerprint
   * WebAuthn only works on the Passly HTTPS page, so every extension document (the
   * QuickAccess popup, the login / recover iframes) hands it over to the page.
   * @returns {boolean}
   */
  static usePassboltPageOrigin() {
    if (globalThis.location?.protocol === "moz-extension:") {
      return true;
    }
    return BiometricAuthClientService.isExtensionPage() && this.isLinuxDesktop();
  }

  /**
   * Returns whether the browser runs on desktop Linux (not ChromeOS, not Android).
   * @returns {boolean}
   */
  static isLinuxDesktop() {
    const navigator = globalThis.navigator;
    const userAgentDataPlatform = navigator?.userAgentData?.platform;
    if (userAgentDataPlatform) {
      return userAgentDataPlatform === "Linux";
    }
    const userAgent = navigator?.userAgent || "";
    return /linux/i.test(navigator?.platform || userAgent) && !/android|cros/i.test(userAgent);
  }

  /**
   * Returns whether this extension document is running inside a cross-origin iframe
   * embedded in a Passbolt HTTPS page (e.g. passbolt-iframe-login.html).
   * In Chromium, cross-origin iframes without a publickey-credentials-create Permissions Policy
   * cannot invoke WebAuthn directly and must delegate to the parent HTTPS page.
   * @returns {boolean}
   */
  static isEmbeddedExtensionFrame() {
    if (!["chrome-extension:", "moz-extension:", "safari-web-extension:"].includes(globalThis.location?.protocol)) {
      return false;
    }
    try {
      return (
        typeof globalThis.self !== "undefined" &&
        typeof globalThis.top !== "undefined" &&
        globalThis.self !== globalThis.top
      );
    } catch {
      return true;
    }
  }

  /**
   * Returns whether the Permissions Policy of this document allows a WebAuthn feature.
   * Embedded extension frames only get it when the Passly page delegates it with the
   * iframe `allow` attribute (styleguide 6.1.7+).
   * @param {string} [feature="publickey-credentials-get"] The Permissions Policy feature.
   * @returns {boolean}
   */
  static isWebAuthnAllowedByPolicy(feature = "publickey-credentials-get") {
    const policy = globalThis.document?.permissionsPolicy || globalThis.document?.featurePolicy;
    if (typeof policy?.allowsFeature !== "function") {
      return false;
    }
    try {
      return policy.allowsFeature(feature) === true;
    } catch {
      return false;
    }
  }

  /**
   * Returns whether WebAuthn can run in this document instead of being relayed to the Passly page:
   * top-level pages, and embedded extension frames the page delegated WebAuthn to. Only such
   * extension documents can use credentials bound to the extension origin.
   * @returns {boolean}
   */
  static canRunWebAuthnLocally() {
    if (this.usePassboltPageOrigin()) {
      return false;
    }
    return !this.isEmbeddedExtensionFrame() || this.isWebAuthnAllowedByPolicy();
  }

  /**
   * Get the relying party id for the current account domain.
   * @param {Port} port The extension port.
   * @returns {Promise<string|null>}
   */
  static async getRpId(port) {
    if (["http:", "https:"].includes(globalThis.location?.protocol)) {
      return BiometricAuthClientService.normalizeRpId(globalThis.location?.hostname, null);
    }

    try {
      return BiometricAuthClientService.normalizeRpId(await port.request("passbolt.addon.get-domain"));
    } catch {
      return BiometricAuthClientService.normalizeRpId();
    }
  }

  /**
   * Returns whether biometric auth is available.
   * @param {Port} port The extension port.
   * @returns {Promise<boolean>}
   */
  static async isAvailable(port) {
    return this.withPasskeyProviderSuspended(async () => {
      const rpId = await this.getRpId(port);
      if (this.usePassboltPageOrigin() || this.isEmbeddedExtensionFrame()) {
        try {
          if (await port.request("passbolt.biometric-auth.is-available-in-page", rpId)) {
            return true;
          }
        } catch {
          // Fall back to direct check below.
        }
      }
      if (await BiometricAuthClientService.isAvailable(rpId).catch(() => false)) {
        return true;
      }
      return false;
    });
  }

  /**
   * Create a biometric auth configuration.
   * @param {Port} port The extension port.
   * @param {string} passphrase The passphrase to protect.
   * @returns {Promise<object>}
   */
  static async createConfiguration(port, passphrase) {
    return this.withPasskeyProviderSuspended(async () => {
      const rpId = await this.getRpId(port);
      if (this.usePassboltPageOrigin() || this.isEmbeddedExtensionFrame()) {
        try {
          return await port.request("passbolt.biometric-auth.create-configuration-in-page", passphrase, rpId);
        } catch (relayError) {
          if (this.usePassboltPageOrigin()) {
            throw relayError;
          }
          return BiometricAuthClientService.createConfiguration(passphrase, rpId);
        }
      }
      try {
        return await BiometricAuthClientService.createConfiguration(passphrase, rpId);
      } catch (error) {
        if (this.isUnavailableError(error)) {
          try {
            return await port.request("passbolt.biometric-auth.create-configuration-in-page", passphrase, rpId);
          } catch {
            throw error;
          }
        }
        throw error;
      }
    });
  }

  /**
   * Unlock a biometric auth configuration.
   * @param {Port} port The extension port.
   * @param {object} configuration The encrypted biometric auth configuration.
   * @returns {Promise<string>}
   */
  static async unlock(port, configuration) {
    return this.withPasskeyProviderSuspended(async () => {
      const rpId = await this.getRpId(port);
      // Embedded frames allowed to use WebAuthn behave like the QuickAccess popup.
      if (!(await this.shouldUnlockLocally(configuration))) {
        try {
          return await port.request("passbolt.biometric-auth.unlock-in-page", configuration, rpId);
        } catch {
          return BiometricAuthClientService.unlock(configuration, rpId);
        }
      }
      try {
        return await this.unlockDirectly(port, configuration, rpId);
      } catch (error) {
        /*
         * Relay to the HTTPS page only when WebAuthn cannot run here at all. A cancelled or
         * timed out prompt must not open a second one on the page, and a credential bound to
         * the extension origin can never be asserted by the page.
         */
        if (
          this.isWebAuthnBlockedError(error) &&
          !BiometricAuthClientService.isExtensionOriginConfiguration(configuration)
        ) {
          try {
            return await port.request("passbolt.biometric-auth.unlock-in-page", configuration, rpId);
          } catch {
            throw error;
          }
        }
        throw error;
      }
    });
  }

  /**
   * Returns whether the unlock should run in this document rather than on the Passly page.
   * A configuration enrolled on the Passly page without WebAuthn PRF keeps its AES key in
   * the IndexedDB of the page origin: an extension document cannot decrypt it.
   * @param {object} configuration The encrypted biometric auth configuration.
   * @returns {Promise<boolean>}
   */
  static async shouldUnlockLocally(configuration) {
    if (!this.canRunWebAuthnLocally()) {
      return false;
    }
    if (
      !BiometricAuthClientService.isExtensionPage() ||
      BiometricAuthClientService.isExtensionOriginConfiguration(configuration)
    ) {
      return true;
    }
    return BiometricAuthClientService.hasLocalDecryptionKey(configuration);
  }

  /**
   * Unlock in the current document and, on extension pages, persist the RP ID the
   * credential really answered for, so the next unlock goes straight to Touch ID.
   * @param {Port} port The extension port.
   * @param {object} configuration The encrypted biometric auth configuration.
   * @param {string|null} rpId The relying party id of the current Passly domain.
   * @returns {Promise<string>}
   */
  static async unlockDirectly(port, configuration, rpId) {
    const { passphrase, rpId: effectiveRpId } = await BiometricAuthClientService.unlockWithDetails(configuration, rpId);
    if (
      BiometricAuthClientService.isExtensionPage() &&
      effectiveRpId &&
      (!configuration.rp_id_verified || configuration.rp_id !== effectiveRpId)
    ) {
      await this.saveVerifiedRpId(port, configuration, effectiveRpId);
    }
    return passphrase;
  }

  /**
   * Best-effort update of the stored configuration after a successful unlock.
   * Never blocks or fails the unlock itself.
   * @param {Port} port The extension port.
   * @param {object} configuration The encrypted biometric auth configuration.
   * @param {string} rpId The RP ID the credential answered for.
   * @returns {Promise<void>}
   */
  static async saveVerifiedRpId(port, configuration, rpId) {
    const verifiedConfiguration = { ...configuration, rp_id: rpId, rp_id_verified: true };
    let timeoutId;
    const timeout = new Promise((resolve) => {
      timeoutId = setTimeout(resolve, SAVE_VERIFIED_RP_ID_TIMEOUT);
    });
    try {
      await Promise.race([port.request("passbolt.biometric-auth.save-configuration", verifiedConfiguration), timeout]);
    } catch {
      // The configuration keeps working through the unverified fallback.
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Return only PassKey configurations that were created for the current Passbolt HTTPS origin.
   * Older Chrome extension-origin configurations cannot be used from the Passbolt page origin.
   * @param {Port} port The extension port.
   * @param {object|null} configuration The stored encrypted biometric auth configuration.
   * @returns {Promise<object|null>}
   */
  static async getCompatibleConfiguration(port, configuration) {
    if (!configuration) {
      return null;
    }

    const rpId = await this.getRpId(port);
    if (rpId === null) {
      return configuration.rp_id ? null : configuration;
    }

    if (["http:", "https:"].includes(globalThis.location?.protocol) && !configuration.rp_id) {
      return null;
    }

    if (configuration.rp_id && configuration.rp_id !== rpId) {
      /*
       * Credentials created for the extension origin only work in documents of this extension
       * that may call WebAuthn themselves: top-level pages, or embedded frames delegated by the page.
       */
      return this.canRunWebAuthnLocally() && BiometricAuthClientService.isExtensionOriginConfiguration(configuration)
        ? configuration
        : null;
    }

    return configuration;
  }

  /**
   * Returns whether an error is an expected browser-level biometric unavailability error.
   * @param {Error|DOMException|object} error The error.
   * @returns {boolean}
   */
  static isUnavailableError(error) {
    return BiometricAuthClientService.isUnavailableError(error);
  }

  /**
   * Returns whether WebAuthn could not run in this document at all, as opposed to the
   * user cancelling the prompt or letting it time out (a plain NotAllowedError).
   * @param {Error|DOMException|object} error The error.
   * @returns {boolean}
   */
  static isWebAuthnBlockedError(error) {
    const message = error?.message || "";
    return (
      error?.name === "SecurityError" ||
      message.includes("Biometric authentication is not available in this browser context") ||
      message.includes("The operation is insecure") ||
      (error?.name === "NotAllowedError" && /feature is not enabled|Permissions Policy/i.test(message))
    );
  }

  /**
   * Run a callback while the MV3 passkey proxy is detached.
   * Passly's local biometric auth uses WebAuthn internally and must not be
   * captured by the vault passkey provider.
   * @param {Function} callback The WebAuthn callback to execute.
   * @returns {Promise<*>}
   */
  static async withPasskeyProviderSuspended(callback) {
    const suspensionMode = await this.suspendPasskeyProvider();
    try {
      return await callback();
    } finally {
      if (suspensionMode === "runtime") {
        await this.sendPasskeyProviderMessage(PASSKEY_PROVIDER_MESSAGES.RESUME);
      } else if (suspensionMode === "direct") {
        const didResumeViaRuntime = await this.sendPasskeyProviderMessage(PASSKEY_PROVIDER_MESSAGES.RESUME);
        if (!didResumeViaRuntime) {
          await this.attachPasskeyProviderDirectlyIfEnabled();
        }
      } else {
        await this.sendPasskeyProviderMessage(PASSKEY_PROVIDER_MESSAGES.RESUME);
      }
    }
  }

  /**
   * Suspend the MV3 passkey provider before running an internal biometric WebAuthn request.
   * @returns {Promise<"runtime"|"direct"|null>} The suspension mode used.
   */
  static async suspendPasskeyProvider() {
    if (await this.sendPasskeyProviderMessage(PASSKEY_PROVIDER_MESSAGES.SUSPEND)) {
      return "runtime";
    }

    if (await this.callWebAuthenticationProxyDirectly("detach")) {
      return "direct";
    }

    return null;
  }

  /**
   * Send a best-effort internal message to the MV3 service worker.
   * @param {string} name The message name.
   * @returns {Promise<boolean>} true when the service worker acknowledged it.
   */
  static async sendPasskeyProviderMessage(name) {
    const runtime = (typeof browser !== "undefined" && browser?.runtime) || globalThis.chrome?.runtime;
    if (!runtime?.sendMessage) {
      return false;
    }

    try {
      const response = await runtime.sendMessage({ name });
      return response?.ok === true && response?.result !== false;
    } catch {
      return false;
    }
  }

  /**
   * Re-attach the MV3 passkey provider after a direct fallback detach.
   * @returns {Promise<boolean>}
   */
  static async attachPasskeyProviderDirectlyIfEnabled() {
    if (!(await this.isPasskeyProviderEnabled())) {
      return false;
    }

    return this.callWebAuthenticationProxyDirectly("attach");
  }

  /**
   * Returns whether the hidden MV3 passkey provider switch is enabled.
   * @returns {Promise<boolean>}
   */
  static async isPasskeyProviderEnabled() {
    const storage = (typeof browser !== "undefined" && browser?.storage) || globalThis.chrome?.storage;
    if (!storage?.local?.get) {
      return true;
    }

    try {
      const settings = await storage.local.get(PASSKEY_PROVIDER_ENABLED_STORAGE_KEY);
      return settings[PASSKEY_PROVIDER_ENABLED_STORAGE_KEY] ?? true;
    } catch {
      return true;
    }
  }

  /**
   * Direct extension-page fallback for browsers exposing chrome.webAuthenticationProxy.
   * @param {"attach"|"detach"} action The proxy action.
   * @returns {Promise<boolean>}
   */
  static async callWebAuthenticationProxyDirectly(action) {
    const webAuthenticationProxy = globalThis.chrome?.webAuthenticationProxy;
    if (typeof webAuthenticationProxy?.[action] !== "function") {
      return false;
    }

    try {
      await webAuthenticationProxy[action]();
      return true;
    } catch {
      return false;
    }
  }
}

export default BiometricAuthRuntimeService;
