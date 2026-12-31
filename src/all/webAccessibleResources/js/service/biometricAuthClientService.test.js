/**
 * Passly ~ Open source password manager for teams
 * Copyright (c) Svaroh
 *
 * Licensed under GNU Affero General Public License version 3 of the or any later version.
 * For full copyright and license information, please see the LICENSE.txt
 * Redistributions of files must retain the above copyright notice.
 *
 * @copyright     Copyright (c) Svaroh
 * @license       https://opensource.org/licenses/AGPL-3.0 AGPL License
 * @link          https://passly.svaroh.net Passly
 * @since         6.1.31
 */

import BiometricAuthClientService from "./biometricAuthClientService";

describe("BiometricAuthClientService", () => {
  const originalLocation = globalThis.location;
  const domainRpId = "pass.66ton99.org.ua";
  const extensionRpId = "storeextensionid";
  const credentialIdBytes = new Uint8Array([1, 2, 3, 4]);
  const credentialId = "AQIDBA";
  let originalPublicKeyCredential;

  const buildCredential = () => ({
    rawId: credentialIdBytes.slice().buffer,
    getClientExtensionResults: () => ({ prf: { results: { first: new Uint8Array(32).fill(7).buffer } } }),
  });

  const namedError = (name) => {
    const error = new Error(name);
    error.name = name;
    return error;
  };

  const mockLocation = (location) => {
    Object.defineProperty(globalThis, "location", { configurable: true, value: location });
  };

  beforeEach(() => {
    mockLocation({ protocol: "chrome-extension:", hostname: extensionRpId });
    originalPublicKeyCredential = global.PublicKeyCredential;
    global.PublicKeyCredential = {
      isUserVerifyingPlatformAuthenticatorAvailable: jest.fn().mockResolvedValue(true),
    };
    navigator.credentials = {
      create: jest.fn().mockImplementation(async () => buildCredential()),
      get: jest.fn().mockImplementation(async () => buildCredential()),
    };
  });

  afterEach(() => {
    global.PublicKeyCredential = originalPublicKeyCredential;
    delete navigator.credentials;
    Object.defineProperty(globalThis, "location", { configurable: true, value: originalLocation });
  });

  describe("::createConfiguration", () => {
    it("Should record the Passly domain when the browser accepts it as RP ID.", async () => {
      const configuration = await BiometricAuthClientService.createConfiguration("passphrase", domainRpId);

      expect(navigator.credentials.create.mock.calls[0][0].publicKey.rp.id).toBe(domainRpId);
      expect(configuration).toEqual(
        expect.objectContaining({ credential_id: credentialId, rp_id: domainRpId, rp_id_verified: true }),
      );
    });

    it("Should record the extension origin RP ID when the browser refuses the Passly domain.", async () => {
      navigator.credentials.create.mockRejectedValueOnce(namedError("SecurityError"));

      const configuration = await BiometricAuthClientService.createConfiguration("passphrase", domainRpId);

      expect(navigator.credentials.create).toHaveBeenCalledTimes(2);
      expect(navigator.credentials.create.mock.calls[1][0].publicKey.rp.id).toBeUndefined();
      expect(configuration).toEqual(expect.objectContaining({ rp_id: extensionRpId, rp_id_verified: true }));
    });

    it("Should not prompt again for the same RP ID after the user cancels on the Passly page.", async () => {
      mockLocation({ protocol: "https:", hostname: domainRpId });
      navigator.credentials.create.mockRejectedValueOnce(namedError("NotAllowedError"));

      await expect(BiometricAuthClientService.createConfiguration("passphrase", domainRpId)).rejects.toThrow(
        "NotAllowedError",
      );
      expect(navigator.credentials.create).toHaveBeenCalledTimes(1);
    });
  });

  describe("::hasLocalDecryptionKey", () => {
    it("Should not need a local key for PRF configurations.", async () => {
      const storedKeySpy = jest.spyOn(BiometricAuthClientService, "getStoredLocalAesKey");

      await expect(
        BiometricAuthClientService.hasLocalDecryptionKey({ credential_id: credentialId, key_storage: "prf" }),
      ).resolves.toBe(true);
      expect(storedKeySpy).not.toHaveBeenCalled();
    });

    it("Should report whether the IndexedDB key of this origin is available.", async () => {
      const configuration = { credential_id: credentialId, key_storage: "indexeddb" };
      jest.spyOn(BiometricAuthClientService, "getStoredLocalAesKey").mockResolvedValueOnce({});
      await expect(BiometricAuthClientService.hasLocalDecryptionKey(configuration)).resolves.toBe(true);

      jest
        .spyOn(BiometricAuthClientService, "getStoredLocalAesKey")
        .mockRejectedValueOnce(new Error("The local biometric encryption key is not available."));
      await expect(BiometricAuthClientService.hasLocalDecryptionKey(configuration)).resolves.toBe(false);
    });
  });

  describe("::unlockWithDetails", () => {
    it("Should decrypt the passphrase of a configuration it created.", async () => {
      const configuration = await BiometricAuthClientService.createConfiguration("secret passphrase", domainRpId);

      await expect(BiometricAuthClientService.unlockWithDetails(configuration, domainRpId)).resolves.toEqual({
        passphrase: "secret passphrase",
        rpId: domainRpId,
      });
      expect(navigator.credentials.get.mock.calls[0][0].publicKey.rpId).toBe(domainRpId);
    });

    it("Should ask for the extension origin RP ID straight away for extension-origin configurations.", async () => {
      navigator.credentials.create.mockRejectedValueOnce(namedError("SecurityError"));
      const configuration = await BiometricAuthClientService.createConfiguration("secret passphrase", domainRpId);

      await expect(BiometricAuthClientService.unlockWithDetails(configuration, domainRpId)).resolves.toEqual({
        passphrase: "secret passphrase",
        rpId: extensionRpId,
      });
      expect(navigator.credentials.get).toHaveBeenCalledTimes(1);
      expect(navigator.credentials.get.mock.calls[0][0].publicKey.rpId).toBe(extensionRpId);
    });

    it("Should recover a legacy configuration whose credential really belongs to the extension origin.", async () => {
      const configuration = await BiometricAuthClientService.createConfiguration("secret passphrase", domainRpId);
      // Legacy shape: domain recorded, credential created for the extension origin, no verification flag.
      delete configuration.rp_id_verified;
      navigator.credentials.get.mockRejectedValueOnce(namedError("NotAllowedError"));

      await expect(BiometricAuthClientService.unlockWithDetails(configuration, domainRpId)).resolves.toEqual({
        passphrase: "secret passphrase",
        rpId: extensionRpId,
      });
      expect(navigator.credentials.get).toHaveBeenCalledTimes(2);
      expect(navigator.credentials.get.mock.calls[0][0].publicKey.rpId).toBe(domainRpId);
      expect(navigator.credentials.get.mock.calls[1][0].publicKey.rpId).toBeUndefined();
    });

    it("Should not prompt a second time when the user cancels a verified configuration.", async () => {
      const configuration = await BiometricAuthClientService.createConfiguration("secret passphrase", domainRpId);
      navigator.credentials.get.mockRejectedValueOnce(namedError("NotAllowedError"));

      await expect(BiometricAuthClientService.unlockWithDetails(configuration, domainRpId)).rejects.toThrow(
        "NotAllowedError",
      );
      expect(navigator.credentials.get).toHaveBeenCalledTimes(1);
    });

    it("Should use the extension origin for configurations without rp_id on extension pages.", async () => {
      const configuration = await BiometricAuthClientService.createConfiguration("secret passphrase", domainRpId);
      delete configuration.rp_id;
      delete configuration.rp_id_verified;

      await expect(BiometricAuthClientService.unlockWithDetails(configuration, domainRpId)).resolves.toEqual({
        passphrase: "secret passphrase",
        rpId: extensionRpId,
      });
      expect(navigator.credentials.get).toHaveBeenCalledTimes(1);
      expect(navigator.credentials.get.mock.calls[0][0].publicKey.rpId).toBe(extensionRpId);
    });
  });
});
