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
 * @since         5.12.135
 */

import { parse } from "tldts";
import GetActiveAccountService from "../../../../all/background_page/service/account/getActiveAccountService";
import isMissingAccountError from "../../../../all/background_page/service/account/isMissingAccountError";
import storage from "../../../../all/background_page/sdk/storage";

class PasskeyContentFallbackService {
  /**
   * @param {object} requestDetails
   * @param {object} sender
   * @returns {object}
   */
  static prepareRequestDetails(requestDetails, sender) {
    if (!requestDetails || typeof requestDetails !== "object") {
      throw new TypeError("The content WebAuthn request details should be an object.");
    }

    const senderOrigin = this.getSenderOrigin(sender);
    return {
      ...requestDetails,
      origin: senderOrigin || requestDetails.origin,
    };
  }

  /**
   * @param {object} sender
   * @returns {string|null}
   */
  static getSenderOrigin(sender) {
    try {
      return new URL(sender?.url || sender?.origin || "").origin;
    } catch {
      return null;
    }
  }

  /**
   * Decide if the content-script fallback should yield to native WebAuthn.
   * @param {string} origin
   * @param {Function} isEnabled
   * @returns {Promise<boolean>}
   */
  static async shouldSkip(origin, isEnabled = () => true) {
    return Boolean(await this.getSkipReason(origin, isEnabled));
  }

  /**
   * Explain why the content-script fallback should yield to native WebAuthn.
   * @param {string} origin
   * @param {Function} isEnabled
   * @returns {Promise<string|null>}
   */
  static async getSkipReason(origin, isEnabled = () => true) {
    if (!(await isEnabled())) {
      return "disabled";
    }

    let ownDomain = null;
    try {
      const account = await GetActiveAccountService.get();
      ownDomain = account?.domain;
    } catch (error) {
      if (isMissingAccountError(error)) {
        return "no-active-account";
      }
      try {
        ownDomain = storage?.getItem?.("user")?.settings?.domain;
      } catch {
        // ignore
      }
    }

    if (ownDomain && origin) {
      try {
        if (new URL(ownDomain).origin === new URL(origin).origin) {
          return "own-passly-domain";
        }
      } catch {
        return "invalid-origin";
      }
    }

    return null;
  }

  /**
   * Validate that the requested RP ID is authorized by the caller origin.
   * Under W3C WebAuthn Level 3 (§5.1.4.1), the origin's effective domain must equal
   * rpId or end with a period followed by rpId, and rpId must not be a public suffix.
   * @param {string|null|undefined} rpId
   * @param {string} origin
   * @returns {boolean}
   */
  static isAuthorizedRpId(rpId, origin) {
    if (!rpId || typeof rpId !== "string") {
      return true;
    }
    let originHostname;
    try {
      originHostname = new URL(origin).hostname.toLowerCase();
    } catch {
      return false;
    }
    const cleanRpId = rpId.trim().toLowerCase();
    if (
      !cleanRpId ||
      cleanRpId.includes(":") ||
      cleanRpId.includes("/") ||
      cleanRpId.includes(" ") ||
      cleanRpId.includes("\\")
    ) {
      return false;
    }
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(cleanRpId)) {
      return false;
    }

    if (originHostname === cleanRpId) {
      return true;
    }

    if (!originHostname.endsWith("." + cleanRpId)) {
      return false;
    }

    if (!cleanRpId.includes(".") && cleanRpId !== "localhost") {
      return false;
    }

    if (/\d+$/.test(cleanRpId)) {
      return false;
    }

    try {
      const parsed = parse(cleanRpId, { allowPrivateDomains: true });
      if (parsed.domain === null && cleanRpId !== "localhost") {
        return false;
      }
    } catch {
      // Fallback
    }

    return true;
  }
}

export default PasskeyContentFallbackService;
