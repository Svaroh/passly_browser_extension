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

import fs from "fs";
import path from "path";
import {
  PASSKEY_PROVIDER_CHANNELS,
  PASSKEY_PROVIDER_MESSAGES,
  PASSKEY_PROVIDER_PAGE_SCRIPT_PATH,
  PASSKEY_PROVIDER_PORT_NAME,
} from "../../../../all/passkey/passkeyProviderConstants";

function readContentScriptSource(fileName) {
  return fs.readFileSync(path.resolve(__dirname, "../../../contentScripts/js/passkey-provider", fileName), "utf8");
}

function expectSourceConst(source, name, value) {
  expect(source).toContain(`const ${name} = "${value}";`);
}

/**
 * Extract a top-level `function <name>(...) { ... }` body using brace matching. The passkey
 * provider helpers being compared contain no braces inside strings, regexes, or comments, so a
 * naive counter is sufficient and keeps this drift guard dependency-free.
 * @param {string} source
 * @param {string} funcName
 * @returns {string|null}
 */
function extractFunction(source, funcName) {
  const start = source.indexOf(`function ${funcName}(`);
  if (start === -1) {
    return null;
  }
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

describe("passkey provider content-script protocol", () => {
  const bridgeSource = readContentScriptSource("passkeyProviderBridge.js");
  const pageSource = readContentScriptSource("passkeyProviderPageScript.js");

  it("keeps bridge and page channel names aligned with shared constants", () => {
    for (const source of [bridgeSource, pageSource]) {
      expectSourceConst(source, "CHANNEL_INIT", PASSKEY_PROVIDER_CHANNELS.INIT);
      expectSourceConst(source, "CHANNEL_ACK", PASSKEY_PROVIDER_CHANNELS.ACK);
      expectSourceConst(source, "CHANNEL_REQUEST", PASSKEY_PROVIDER_CHANNELS.REQUEST);
      expectSourceConst(source, "CHANNEL_RESPONSE", PASSKEY_PROVIDER_CHANNELS.RESPONSE);
    }
  });

  it("keeps bridge and page request names aligned with shared constants", () => {
    for (const source of [bridgeSource, pageSource]) {
      expectSourceConst(source, "MESSAGE_CREATE", PASSKEY_PROVIDER_MESSAGES.CONTENT_CREATE);
      expectSourceConst(source, "MESSAGE_GET", PASSKEY_PROVIDER_MESSAGES.CONTENT_GET);
      expectSourceConst(source, "MESSAGE_UVPAA", PASSKEY_PROVIDER_MESSAGES.CONTENT_UVPAA);
      expectSourceConst(source, "MESSAGE_CONFIRM", PASSKEY_PROVIDER_MESSAGES.CONFIRM);
      expectSourceConst(source, "MESSAGE_SUSPEND", PASSKEY_PROVIDER_MESSAGES.SUSPEND);
      expectSourceConst(source, "MESSAGE_RESUME", PASSKEY_PROVIDER_MESSAGES.RESUME);
      expectSourceConst(source, "MESSAGE_DISMISS_CONFIRM", PASSKEY_PROVIDER_MESSAGES.DISMISS_CONFIRM);
    }
  });

  it("keeps bridge runtime transport constants aligned with shared constants", () => {
    expectSourceConst(bridgeSource, "PORT_NAME", PASSKEY_PROVIDER_PORT_NAME);
    expectSourceConst(bridgeSource, "PAGE_SCRIPT_PATH", PASSKEY_PROVIDER_PAGE_SCRIPT_PATH);
  });

  it("includes singleton dialog guard keyed by operation and rpId, dismiss cooldown, and stale-dialog teardown in bridge", () => {
    expect(bridgeSource).toContain("activeConfirmation");
    expect(bridgeSource).toContain("confirmationKey");
    expect(bridgeSource).toContain("dismissedOrigins");
    expect(bridgeSource).toContain("DISMISS_COOLDOWN_MS");
    expect(bridgeSource).toContain("host.style.setProperty");
    expect(bridgeSource).toContain("teardown");
    expect(bridgeSource).toContain("unsupported-create-options");
    expect(bridgeSource).toContain("isValidRpId");
    expect(bridgeSource).toContain("activeConsent");
    expect(bridgeSource).toContain("consentTicket");
    // The 55s timeout must not start the anti-spam cooldown; only an explicit dismissal does.
    expect(bridgeSource).toContain("finish(false, false), 55_000");
    expect(bridgeSource).toContain("finish(false, true)");
  });

  it("includes abort handling, dismiss-on-abort, and options validation in page script", () => {
    expect(pageSource).toContain("options.signal?.aborted");
    expect(pageSource).toContain("isValidPublicKeyGetOptions");
    expect(pageSource).toContain("isValidRpId");
    expect(pageSource).toContain("withAbort");
    expect(pageSource).toContain("MESSAGE_DISMISS_CONFIRM");
    expect(pageSource).toContain("AbortError");
    expect(pageSource).toContain("consentTicket");
  });

  it("keeps the duplicated isValidRpId implementations in bridge and page script identical", () => {
    const bridgeRpId = extractFunction(bridgeSource, "isValidRpId");
    const pageRpId = extractFunction(pageSource, "isValidRpId");
    expect(bridgeRpId).not.toBeNull();
    expect(pageRpId).not.toBeNull();
    expect(bridgeRpId).toBe(pageRpId);
  });

  it("validates RP ID edge cases correctly in isValidRpId", () => {
    const bridgeRpIdCode = extractFunction(bridgeSource, "isValidRpId");
    const isValidRpId = new Function(`${bridgeRpIdCode}; return isValidRpId;`)();

    // Probe filtering & malformed syntax
    expect(isValidRpId(":invalid:", "www.aliexpress.com")).toBe(false);
    expect(isValidRpId("http://example.com", "example.com")).toBe(false);
    expect(isValidRpId("example.com/path", "example.com")).toBe(false);
    expect(isValidRpId("example.com:443", "example.com")).toBe(false);
    expect(isValidRpId(" Example.COM ", "example.com")).toBe(false);
    expect(isValidRpId("example.com.", "example.com")).toBe(false);
    expect(isValidRpId("foo..bar.com", "foo.bar.com")).toBe(false);

    // Bare public suffixes
    expect(isValidRpId("com", "example.com")).toBe(false);
    expect(isValidRpId("net", "example.net")).toBe(false);
    expect(isValidRpId("co.uk", "shop.example.co.uk")).toBe(false);
    expect(isValidRpId("com.au", "shop.example.com.au")).toBe(false);
    expect(isValidRpId("github.io", "foo.github.io")).toBe(false);
    expect(isValidRpId("pages.dev", "foo.pages.dev")).toBe(false);

    // IP addresses and IP suffixes
    expect(isValidRpId("168.1.10", "192.168.1.10")).toBe(false);
    expect(isValidRpId("192.168.1.10", "192.168.1.10")).toBe(true);

    // Exact matches
    expect(isValidRpId("localhost", "localhost")).toBe(true);
    expect(isValidRpId("nas", "nas")).toBe(true);
    expect(isValidRpId("example.com", "example.com")).toBe(true);
    expect(isValidRpId("xn--e1afmkfd.xn--j1amh", "xn--e1afmkfd.xn--j1amh")).toBe(true);

    // Subdomains
    expect(isValidRpId("example.com", "login.example.com")).toBe(true);
    expect(isValidRpId("example.com", "deep.sub.example.com")).toBe(true);

    // Domain mismatch
    expect(isValidRpId("evil-example.com", "example.com")).toBe(false);
    expect(isValidRpId("ample.com", "example.com")).toBe(false);
    expect(isValidRpId("nas", "sub.nas")).toBe(false);
  });
});
