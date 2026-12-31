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

import BiometricAuthRuntimeService from "./biometricAuthRuntimeService";
import BiometricAuthClientService from "./biometricAuthClientService";
import { PASSKEY_PROVIDER_MESSAGES } from "../../../passkey/passkeyProviderConstants";

describe("BiometricAuthRuntimeService", () => {
  const originalLocation = globalThis.location;
  const passkeyProviderSuspendMessage = PASSKEY_PROVIDER_MESSAGES.SUSPEND;
  const passkeyProviderResumeMessage = PASSKEY_PROVIDER_MESSAGES.RESUME;

  beforeEach(() => {
    browser.runtime.sendMessage.mockClear();
    // Node reports the host OS through navigator.platform: keep the suite independent of the CI runner.
    jest.spyOn(BiometricAuthRuntimeService, "isLinuxDesktop").mockReturnValue(false);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete chrome.webAuthenticationProxy;
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  const mockLocation = (location) => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: location,
    });
  };

  describe("::usePassboltPageOrigin", () => {
    it("Should use Chrome extension pages directly without page delegation.", () => {
      mockLocation({ protocol: "chrome-extension:" });

      expect(BiometricAuthRuntimeService.usePassboltPageOrigin()).toBe(false);
    });

    it("Should delegate WebAuthn from Firefox extension pages to the Passbolt HTTPS origin.", () => {
      mockLocation({ protocol: "moz-extension:" });

      expect(BiometricAuthRuntimeService.usePassboltPageOrigin()).toBe(true);
    });

    it("Should use the current HTTPS page origin directly.", () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });

      expect(BiometricAuthRuntimeService.usePassboltPageOrigin()).toBe(false);
    });

    it("Should delegate WebAuthn from Chrome extension pages to the Passly HTTPS page on Linux.", () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      BiometricAuthRuntimeService.isLinuxDesktop.mockReturnValue(true);

      expect(BiometricAuthRuntimeService.usePassboltPageOrigin()).toBe(true);
      expect(BiometricAuthRuntimeService.canRunWebAuthnLocally()).toBe(false);
    });

    it("Should keep running WebAuthn directly on the Passly HTTPS page on Linux.", () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      BiometricAuthRuntimeService.isLinuxDesktop.mockReturnValue(true);

      expect(BiometricAuthRuntimeService.usePassboltPageOrigin()).toBe(false);
      expect(BiometricAuthRuntimeService.canRunWebAuthnLocally()).toBe(true);
    });
  });

  describe("::isLinuxDesktop", () => {
    const originalNavigator = globalThis.navigator;
    const mockNavigator = (navigator) => {
      Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: navigator });
    };

    beforeEach(() => {
      BiometricAuthRuntimeService.isLinuxDesktop.mockRestore();
    });

    afterEach(() => {
      mockNavigator(originalNavigator);
    });

    it.each([
      ["Chrome on Linux (User-Agent Client Hints)", { userAgentData: { platform: "Linux" } }, true],
      ["Chrome on macOS (User-Agent Client Hints)", { userAgentData: { platform: "macOS" } }, false],
      ["ChromeOS (User-Agent Client Hints)", { userAgentData: { platform: "Chrome OS" } }, false],
      ["Linux without Client Hints", { platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }, true],
      [
        "ChromeOS without Client Hints",
        { platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; CrOS x86_64)" },
        false,
      ],
      ["Android", { platform: "Linux armv8l", userAgent: "Mozilla/5.0 (Linux; Android 14)" }, false],
      ["macOS without Client Hints", { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh)" }, false],
      ["Windows without Client Hints", { platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" }, false],
    ])("Should detect %s.", (_label, navigator, expected) => {
      mockNavigator(navigator);

      expect(BiometricAuthRuntimeService.isLinuxDesktop()).toBe(expected);
    });
  });

  describe("::isWebAuthnAllowedByPolicy", () => {
    const originalDocument = globalThis.document;
    const mockDocument = (document) => {
      Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: document });
    };

    afterEach(() => {
      mockDocument(originalDocument);
    });

    it("Should report the Permissions Policy delegated by the Passly page.", () => {
      mockDocument({ featurePolicy: { allowsFeature: (feature) => feature === "publickey-credentials-get" } });

      expect(BiometricAuthRuntimeService.isWebAuthnAllowedByPolicy()).toBe(true);
      expect(BiometricAuthRuntimeService.isWebAuthnAllowedByPolicy("publickey-credentials-create")).toBe(false);
    });

    it("Should prefer the standard permissionsPolicy API when available.", () => {
      mockDocument({
        permissionsPolicy: { allowsFeature: () => true },
        featurePolicy: { allowsFeature: () => false },
      });

      expect(BiometricAuthRuntimeService.isWebAuthnAllowedByPolicy()).toBe(true);
    });

    it("Should treat a browser without the Permissions Policy API as not delegated.", () => {
      mockDocument({});

      expect(BiometricAuthRuntimeService.isWebAuthnAllowedByPolicy()).toBe(false);
    });
  });

  describe("::getRpId", () => {
    it("Should use the active Passbolt hostname on HTTPS pages.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });

      await expect(BiometricAuthRuntimeService.getRpId({ request: jest.fn() })).resolves.toBe("pass.66ton99.org.ua");
    });

    it("Should use the configured trusted domain from Chrome extension pages.", async () => {
      mockLocation({ protocol: "chrome-extension:" });
      const port = {
        request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/"),
      };

      await expect(BiometricAuthRuntimeService.getRpId(port)).resolves.toBe("pass.66ton99.org.ua");
      expect(port.request).toHaveBeenCalledWith("passbolt.addon.get-domain");
    });

    it("Should use the configured trusted domain from Firefox extension pages.", async () => {
      mockLocation({ protocol: "moz-extension:" });
      const port = {
        request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/"),
      };

      await expect(BiometricAuthRuntimeService.getRpId(port)).resolves.toBe("pass.66ton99.org.ua");
      expect(port.request).toHaveBeenCalledWith("passbolt.addon.get-domain");
    });
  });

  describe("::getCompatibleConfiguration", () => {
    it("Should return configurations matching the Passbolt domain on Chrome extension pages.", async () => {
      mockLocation({ protocol: "chrome-extension:" });
      const port = {
        request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/"),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };

      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, configuration)).resolves.toBe(
        configuration,
      );
    });

    it("Should reject mismatched domain configurations on Chrome extension pages.", async () => {
      mockLocation({ protocol: "chrome-extension:" });
      const port = {
        request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/"),
      };
      const configuration = { credential_id: "credential", rp_id: "other.domain.com" };

      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, configuration)).resolves.toBeNull();
    });

    it("Should reject legacy extension-origin configurations without rp_id.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      const configuration = { credential_id: "legacy" };

      await expect(
        BiometricAuthRuntimeService.getCompatibleConfiguration({ request: jest.fn() }, configuration),
      ).resolves.toBeNull();
    });

    it("Should return configurations created for the current Passbolt domain.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };

      await expect(
        BiometricAuthRuntimeService.getCompatibleConfiguration({ request: jest.fn() }, configuration),
      ).resolves.toBe(configuration);
    });

    it("Should accept configurations bound to this extension origin on top-level Chrome extension pages.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "storeextensionid", rp_id_verified: true };

      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, configuration)).resolves.toBe(
        configuration,
      );
    });

    it("Should reject extension-origin configurations inside embedded frames without WebAuthn delegation.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isWebAuthnAllowedByPolicy").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "storeextensionid", rp_id_verified: true };

      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, configuration)).resolves.toBeNull();
    });

    it("Should accept extension-origin configurations inside embedded frames the Passly page delegated WebAuthn to.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isWebAuthnAllowedByPolicy").mockReturnValue(true);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "storeextensionid", rp_id_verified: true };

      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, configuration)).resolves.toBe(
        configuration,
      );
    });

    it("Should reject extension-origin configurations on Linux, where fingerprint login runs on the Passly page.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      BiometricAuthRuntimeService.isLinuxDesktop.mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const extensionConfiguration = { credential_id: "credential", rp_id: "storeextensionid", rp_id_verified: true };
      const domainConfiguration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };

      await expect(
        BiometricAuthRuntimeService.getCompatibleConfiguration(port, extensionConfiguration),
      ).resolves.toBeNull();
      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, domainConfiguration)).resolves.toBe(
        domainConfiguration,
      );
    });

    it("Should reject configurations bound to another extension installation.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "devextensionid", rp_id_verified: true };

      await expect(BiometricAuthRuntimeService.getCompatibleConfiguration(port, configuration)).resolves.toBeNull();
    });
  });

  describe("::unlock", () => {
    it("Should unlock locally from Chrome extension pages.", async () => {
      mockLocation({ protocol: "chrome-extension:" });
      const port = {
        request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/"),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };
      jest
        .spyOn(BiometricAuthClientService, "unlockWithDetails")
        .mockResolvedValue({ passphrase: "passphrase", rpId: "pass.66ton99.org.ua" });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(BiometricAuthClientService.unlockWithDetails).toHaveBeenCalledWith(configuration, "pass.66ton99.org.ua");
    });

    it("Should persist the RP ID a legacy configuration really answered for after an extension page unlock.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : undefined),
        ),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua", ciphertext: "ciphertext" };
      jest
        .spyOn(BiometricAuthClientService, "unlockWithDetails")
        .mockResolvedValue({ passphrase: "passphrase", rpId: "storeextensionid" });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).toHaveBeenCalledWith("passbolt.biometric-auth.save-configuration", {
        credential_id: "credential",
        rp_id: "storeextensionid",
        rp_id_verified: true,
        ciphertext: "ciphertext",
      });
    });

    it("Should not rewrite a verified configuration after an extension page unlock.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "storeextensionid", rp_id_verified: true };
      jest
        .spyOn(BiometricAuthClientService, "unlockWithDetails")
        .mockResolvedValue({ passphrase: "passphrase", rpId: "storeextensionid" });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).not.toHaveBeenCalledWith("passbolt.biometric-auth.save-configuration", expect.anything());
    });

    it("Should not delegate extension-origin configurations to the Passly page when the unlock is cancelled.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "storeextensionid", rp_id_verified: true };
      const notAllowedError = new Error("The operation either timed out or was not allowed.");
      notAllowedError.name = "NotAllowedError";
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockRejectedValue(notAllowedError);

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).rejects.toBe(notAllowedError);
      expect(port.request).not.toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        expect.anything(),
        expect.anything(),
      );
    });

    it("Should unlock inside the embedded login iframe when the Passly page delegated WebAuthn to it.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isWebAuthnAllowedByPolicy").mockReturnValue(true);
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : undefined),
        ),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };
      jest
        .spyOn(BiometricAuthClientService, "unlockWithDetails")
        .mockResolvedValue({ passphrase: "passphrase", rpId: "storeextensionid" });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(BiometricAuthClientService.unlockWithDetails).toHaveBeenCalledWith(configuration, "pass.66ton99.org.ua");
      expect(port.request).not.toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        expect.anything(),
        expect.anything(),
      );
      expect(port.request).toHaveBeenCalledWith("passbolt.biometric-auth.save-configuration", {
        credential_id: "credential",
        rp_id: "storeextensionid",
        rp_id_verified: true,
      });
    });

    it("Should relay unlock from the delegated login iframe to the Passly page on Linux.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      BiometricAuthRuntimeService.isLinuxDesktop.mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isWebAuthnAllowedByPolicy").mockReturnValue(true);
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : "passphrase"),
        ),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua", key_storage: "indexeddb" };
      const localUnlockSpy = jest.spyOn(BiometricAuthClientService, "unlockWithDetails");

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        configuration,
        "pass.66ton99.org.ua",
      );
      expect(localUnlockSpy).not.toHaveBeenCalled();
    });

    it("Should relay unlock to the Passly page when the local AES key lives in the page IndexedDB.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isWebAuthnAllowedByPolicy").mockReturnValue(true);
      jest.spyOn(BiometricAuthClientService, "hasLocalDecryptionKey").mockResolvedValue(false);
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : "passphrase"),
        ),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua", key_storage: "indexeddb" };
      const localUnlockSpy = jest.spyOn(BiometricAuthClientService, "unlockWithDetails");

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        configuration,
        "pass.66ton99.org.ua",
      );
      expect(localUnlockSpy).not.toHaveBeenCalled();
    });

    it("Should relay unlock to the Passly page from embedded frames without WebAuthn delegation.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isWebAuthnAllowedByPolicy").mockReturnValue(false);
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : "passphrase"),
        ),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua", rp_id_verified: true };
      const localUnlockSpy = jest.spyOn(BiometricAuthClientService, "unlockWithDetails");

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        configuration,
        "pass.66ton99.org.ua",
      );
      expect(localUnlockSpy).not.toHaveBeenCalled();
    });

    it("Should not open a second prompt on the Passly page when the user cancels the local prompt.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = { request: jest.fn().mockResolvedValue("https://pass.66ton99.org.ua/") };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua", rp_id_verified: true };
      const cancelError = new Error("The operation either timed out or was not allowed.");
      cancelError.name = "NotAllowedError";
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockRejectedValue(cancelError);

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).rejects.toBe(cancelError);
      expect(port.request).not.toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        expect.anything(),
        expect.anything(),
      );
    });

    it("Should relay unlock to the Passly page when the extension may not claim the Passly domain.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : "passphrase"),
        ),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua", rp_id_verified: true };
      const securityError = new Error("The relying party ID is not a registrable domain suffix.");
      securityError.name = "SecurityError";
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockRejectedValue(securityError);

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        configuration,
        "pass.66ton99.org.ua",
      );
    });

    it("Should delegate unlock to the Passbolt page from Firefox extension pages.", async () => {
      mockLocation({ protocol: "moz-extension:" });
      const port = {
        request: jest.fn((message) => {
          if (message === "passbolt.addon.get-domain") {
            return Promise.resolve("https://pass.66ton99.org.ua/");
          }
          if (message === "passbolt.biometric-auth.unlock-in-page") {
            return Promise.resolve("passphrase");
          }
        }),
      };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.unlock-in-page",
        configuration,
        "pass.66ton99.org.ua",
      );
    });

    it("Should suspend the MV3 passkey provider while running the local biometric WebAuthn unlock.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      const port = { request: jest.fn() };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };
      jest.spyOn(browser.runtime, "sendMessage").mockResolvedValue({ ok: true });
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockImplementation(async () => {
        expect(browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
        expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(1, { name: passkeyProviderSuspendMessage });
        return { passphrase: "passphrase", rpId: "pass.66ton99.org.ua" };
      });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");

      expect(BiometricAuthClientService.unlockWithDetails).toHaveBeenCalledWith(configuration, "pass.66ton99.org.ua");
      expect(browser.runtime.sendMessage).toHaveBeenCalledTimes(2);
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(2, { name: passkeyProviderResumeMessage });
    });

    it("Should resume the MV3 passkey provider when the local biometric WebAuthn unlock fails.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      const port = { request: jest.fn() };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };
      const error = new Error("Biometric unlock failed.");
      jest.spyOn(browser.runtime, "sendMessage").mockResolvedValue({ ok: true });
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockRejectedValue(error);

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).rejects.toThrow(error);

      expect(browser.runtime.sendMessage).toHaveBeenCalledTimes(2);
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(1, { name: passkeyProviderSuspendMessage });
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(2, { name: passkeyProviderResumeMessage });
    });

    it("Should directly detach and re-attach the MV3 passkey provider if the runtime message is not acknowledged.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      const port = { request: jest.fn() };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };
      chrome.webAuthenticationProxy = {
        attach: jest.fn().mockResolvedValue(),
        detach: jest.fn().mockResolvedValue(),
      };
      jest.spyOn(browser.runtime, "sendMessage").mockResolvedValue({ ok: false });
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockImplementation(async () => {
        expect(chrome.webAuthenticationProxy.detach).toHaveBeenCalledTimes(1);
        return { passphrase: "passphrase", rpId: "pass.66ton99.org.ua" };
      });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");

      expect(browser.runtime.sendMessage).toHaveBeenCalledTimes(2);
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(1, { name: passkeyProviderSuspendMessage });
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(2, { name: passkeyProviderResumeMessage });
      expect(chrome.webAuthenticationProxy.attach).toHaveBeenCalledTimes(1);
    });

    it("Should let the service worker re-attach after a direct detach when runtime resume recovers.", async () => {
      mockLocation({ protocol: "https:", hostname: "pass.66ton99.org.ua" });
      const port = { request: jest.fn() };
      const configuration = { credential_id: "credential", rp_id: "pass.66ton99.org.ua" };
      chrome.webAuthenticationProxy = {
        attach: jest.fn().mockResolvedValue(),
        detach: jest.fn().mockResolvedValue(),
      };
      jest
        .spyOn(browser.runtime, "sendMessage")
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({ ok: true });
      jest.spyOn(BiometricAuthClientService, "unlockWithDetails").mockImplementation(async () => {
        expect(chrome.webAuthenticationProxy.detach).toHaveBeenCalledTimes(1);
        return { passphrase: "passphrase", rpId: "pass.66ton99.org.ua" };
      });

      await expect(BiometricAuthRuntimeService.unlock(port, configuration)).resolves.toBe("passphrase");

      expect(browser.runtime.sendMessage).toHaveBeenCalledTimes(2);
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(1, { name: passkeyProviderSuspendMessage });
      expect(browser.runtime.sendMessage).toHaveBeenNthCalledWith(2, { name: passkeyProviderResumeMessage });
      expect(chrome.webAuthenticationProxy.attach).not.toHaveBeenCalled();
    });
  });

  describe("::createConfiguration", () => {
    it("Should delegate Touch ID creation to the Passbolt HTTPS page when running in an embedded Chrome extension iframe.", async () => {
      mockLocation({ protocol: "chrome-extension:" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(true);
      const expectedConfig = { credential_id: "cred-1", rp_id: "pass.66ton99.org.ua" };
      const port = {
        request: jest.fn((message) => {
          if (message === "passbolt.addon.get-domain") {
            return Promise.resolve("https://pass.66ton99.org.ua/");
          }
          if (message === "passbolt.biometric-auth.create-configuration-in-page") {
            return Promise.resolve(expectedConfig);
          }
        }),
      };
      const localCreateSpy = jest.spyOn(BiometricAuthClientService, "createConfiguration");

      await expect(BiometricAuthRuntimeService.createConfiguration(port, "secret-pass")).resolves.toBe(expectedConfig);
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.create-configuration-in-page",
        "secret-pass",
        "pass.66ton99.org.ua",
      );
      expect(localCreateSpy).not.toHaveBeenCalled();
    });

    it("Should enrol on the Passly HTTPS page from the QuickAccess popup on Linux.", async () => {
      mockLocation({ protocol: "chrome-extension:", hostname: "storeextensionid" });
      BiometricAuthRuntimeService.isLinuxDesktop.mockReturnValue(true);
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const expectedConfig = { credential_id: "cred-3", rp_id: "pass.66ton99.org.ua" };
      const port = {
        request: jest.fn((message) =>
          Promise.resolve(message === "passbolt.addon.get-domain" ? "https://pass.66ton99.org.ua/" : expectedConfig),
        ),
      };
      const localCreateSpy = jest.spyOn(BiometricAuthClientService, "createConfiguration");

      await expect(BiometricAuthRuntimeService.createConfiguration(port, "secret-pass")).resolves.toBe(expectedConfig);
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.create-configuration-in-page",
        "secret-pass",
        "pass.66ton99.org.ua",
      );
      expect(localCreateSpy).not.toHaveBeenCalled();
    });

    it("Should fall back to Passbolt HTTPS page delegation when local Touch ID creation fails with NotAllowedError.", async () => {
      mockLocation({ protocol: "chrome-extension:" });
      jest.spyOn(BiometricAuthRuntimeService, "isEmbeddedExtensionFrame").mockReturnValue(false);
      const expectedConfig = { credential_id: "cred-2", rp_id: "pass.66ton99.org.ua" };
      const port = {
        request: jest.fn((message) => {
          if (message === "passbolt.addon.get-domain") {
            return Promise.resolve("https://pass.66ton99.org.ua/");
          }
          if (message === "passbolt.biometric-auth.create-configuration-in-page") {
            return Promise.resolve(expectedConfig);
          }
        }),
      };
      const notAllowedError = new Error("The 'publickey-credentials-create' feature is not enabled in this document.");
      notAllowedError.name = "NotAllowedError";
      jest.spyOn(BiometricAuthClientService, "createConfiguration").mockRejectedValue(notAllowedError);

      await expect(BiometricAuthRuntimeService.createConfiguration(port, "secret-pass")).resolves.toBe(expectedConfig);
      expect(port.request).toHaveBeenCalledWith(
        "passbolt.biometric-auth.create-configuration-in-page",
        "secret-pass",
        "pass.66ton99.org.ua",
      );
    });
  });
});
