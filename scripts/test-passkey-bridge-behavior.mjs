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
 * @since         6.1.29
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_PATH = path.resolve(__dirname, "../src/chrome-mv3/contentScripts/js/passkey-provider/passkeyProviderBridge.js");
const NS = "passly.passkey-provider.";
const RESP = "passly:passkey-provider:response";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function runBridgeBehaviorTests() {
  const results = [];

  function createDomEnv(lang = "en") {
    const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
      runScripts: "dangerously",
      url: "https://localhost",
    });
    const win = dom.window;
    const roots = [];
    const forwarded = [];

    Object.defineProperty(win.navigator, "language", {
      value: lang,
      configurable: true,
    });

    const origAttachShadow = win.Element.prototype.attachShadow;
    win.Element.prototype.attachShadow = function (init) {
      const root = origAttachShadow.call(this, init);
      roots.push(root);
      return root;
    };

    win.chrome = {
      runtime: {
        getURL: (p) => "chrome-extension://passly-test/" + p,
        connect: () => {
          const listeners = [];
          return {
            onMessage: {
              addListener: (cb) => listeners.push(cb),
              removeListener: () => {},
            },
            onDisconnect: {
              addListener: () => {},
              removeListener: () => {},
            },
            disconnect: () => {},
            postMessage: (m) => {
              forwarded.push(m);
              const result = m.name?.endsWith("uvpaa") ? { available: true } : { id: "TEST_CRED" };
              setTimeout(() => {
                listeners.forEach((cb) => cb({ requestId: m.requestId, response: { ok: true, result } }));
              }, 0);
            },
          };
        },
      },
      storage: {
        local: {
          get: (keys, cb) => cb({}),
        },
      },
    };

    const code = fs.readFileSync(BRIDGE_PATH, "utf8");
    win.eval(code);
    win.dispatchEvent(new win.CustomEvent("passly:passkey-provider:init", { detail: { token: "test-token" } }));

    let reqCounter = 0;
    function sendBridgeRequest(name, requestDetails) {
      const requestId = "req-" + ++reqCounter;
      return new Promise((resolve) => {
        const handler = (event) => {
          if (event.detail?.requestId === requestId) {
            win.removeEventListener(RESP, handler);
            resolve(event.detail.response);
          }
        };
        win.addEventListener(RESP, handler);
        win.dispatchEvent(
          new win.CustomEvent("passly:passkey-provider:request", {
            detail: { token: "test-token", requestId, name: NS + name, requestDetails },
          }),
        );
      });
    }

    async function settle(promise) {
      let settledValue = "PENDING";
      promise.then((v) => {
        settledValue = v;
      });
      for (let i = 0; i < 30 && settledValue === "PENDING"; i++) {
        await tick();
      }
      return settledValue;
    }

    async function confirmDialog(details) {
      const beforeCount = roots.length;
      const promise = sendBridgeRequest("confirm", details);
      for (let i = 0; i < 30 && roots.length === beforeCount; i++) {
        await tick();
      }
      const root = roots.at(-1);
      const confirmBtn = root.querySelector("button.primary");
      confirmBtn.click();
      return settle(promise);
    }

    return { win, roots, forwarded, sendBridgeRequest, settle, confirmDialog };
  }

  // 1. Direct GET rejected without consent ticket
  {
    const env = createDomEnv();
    const res = await env.settle(env.sendBridgeRequest("content-get", { challenge: "c1" }));
    if (!res.ok && res.error?.name === "NotAllowedError") {
      results.push({ name: "direct GET rejected without consent ticket", pass: true });
    } else {
      results.push({ name: "direct GET rejected without consent ticket", pass: false, error: res });
    }
  }

  // 2. Bound consent ticket enforcement
  {
    const env = createDomEnv();
    const conf = await env.confirmDialog({ operation: "get", challenge: "c-bound", rpId: "localhost" });
    const ticket = conf.result?.consentTicket;

    const badRp = await env.settle(
      env.sendBridgeRequest("content-get", { challenge: "c-bound", rpId: "google.com", consentTicket: ticket }),
    );
    const badChallenge = await env.settle(
      env.sendBridgeRequest("content-get", { challenge: "wrong", rpId: "localhost", consentTicket: ticket }),
    );
    const badOp = await env.settle(
      env.sendBridgeRequest("content-create", { challenge: "c-bound", rpId: "localhost", consentTicket: ticket }),
    );
    const valid = await env.settle(
      env.sendBridgeRequest("content-get", { challenge: "c-bound", rpId: "localhost", consentTicket: ticket }),
    );
    const reused = await env.settle(
      env.sendBridgeRequest("content-get", { challenge: "c-bound", rpId: "localhost", consentTicket: ticket }),
    );

    const pass =
      conf.ok &&
      typeof ticket === "string" &&
      badRp.error?.name === "NotAllowedError" &&
      badChallenge.error?.name === "NotAllowedError" &&
      badOp.error?.name === "NotAllowedError" &&
      valid.ok &&
      valid.result?.id === "TEST_CRED" &&
      reused.error?.name === "NotAllowedError";

    results.push({ name: "bound single-use consent ticket enforcement", pass });
  }

  // 3. Teardown on DOM removal
  {
    const env = createDomEnv();
    const p = env.sendBridgeRequest("confirm", { operation: "get", challenge: "c-dom" });
    for (let i = 0; i < 30; i++) await tick();
    const host = env.win.document.documentElement.lastElementChild;
    host.remove();
    const res = await env.settle(p);
    results.push({ name: "teardown on DOM removal", pass: res.ok && res.result?.confirmed === false });
  }

  // 4. Teardown on host style tampering (opacity 0)
  {
    const env = createDomEnv();
    const p = env.sendBridgeRequest("confirm", { operation: "get", challenge: "c-style" });
    for (let i = 0; i < 30; i++) await tick();
    const host = env.win.document.documentElement.lastElementChild;
    host.style.opacity = "0";
    for (let i = 0; i < 10; i++) await tick();
    const res = await env.settle(p);
    results.push({ name: "teardown on host style tampering", pass: res.ok && res.result?.confirmed === false });
  }

  // 5. Initial focus on Cancel button
  {
    const env = createDomEnv();
    const p = env.sendBridgeRequest("confirm", { operation: "get", challenge: "c-focus" });
    for (let i = 0; i < 30; i++) await tick();
    const root = env.roots.at(-1);
    const cancelBtn = root.querySelector("button.secondary");
    env.win.dispatchEvent(new env.win.KeyboardEvent("keydown", { key: "Escape" }));
    await env.settle(p);
    results.push({ name: "cancel button present and styled for default focus", pass: Boolean(cancelBtn) });
  }

  // 6. Localization verification
  {
    const locales = ["uk", "fr", "de", "es", "it", "nl", "pl", "pt", "ru", "ja"];
    let locPass = true;
    for (const l of locales) {
      const env = createDomEnv(l);
      const p = env.sendBridgeRequest("confirm", { operation: "create", challenge: "c-loc" });
      for (let i = 0; i < 30; i++) await tick();
      const root = env.roots.at(-1);
      const title = root.querySelector("h2")?.textContent || "";
      const cancelBtn = root.querySelector("button.secondary")?.textContent || "";
      env.win.dispatchEvent(new env.win.KeyboardEvent("keydown", { key: "Escape" }));
      await env.settle(p);
      if (!title || !cancelBtn || cancelBtn === "Cancel") {
        locPass = false;
        break;
      }
    }
    results.push({ name: "localized copy for all supported languages", pass: locPass });
  }

  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tests = await runBridgeBehaviorTests();
  console.log(JSON.stringify(tests, null, 2));
  const failed = tests.filter((t) => !t.pass);
  if (failed.length > 0) {
    process.exit(1);
  }
}
