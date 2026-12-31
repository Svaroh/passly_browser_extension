/**
 * Passbolt ~ Open source password manager for teams
 * Copyright (c) 2020 Passbolt SA (https://www.passbolt.com)
 *
 * Licensed under GNU Affero General Public License version 3 of the or any later version.
 * For full copyright and license information, please see the LICENSE.txt
 * Redistributions of files must retain the above copyright notice.
 *
 * @copyright     Copyright (c) 2020 Passbolt SA (https://www.passbolt.com)
 * @license       https://opensource.org/licenses/AGPL-3.0 AGPL License
 * @link          https://www.passbolt.com Passbolt(tm)
 * @since         3.2.0
 */
import React from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import ExtQuickAccess from "passbolt-styleguide/src/react-quickaccess/ExtQuickAccess";
import Port from "../lib/port";
import BiometricAuthRuntimeService from "../service/biometricAuthRuntimeService";
import BiometricAuthFormService from "../service/biometricAuthFormService";

const QUICKACCESS_FEATURE_REQUEST_PASSPHRASE = "request-passphrase";
const MESSAGE_AUTH_IS_MFA_REQUIRED = "passbolt.auth.is-mfa-required";
const MESSAGE_AUTH_LOGIN = "passbolt.auth.login";

export async function ensureQuickAccessConfigured(port, { detached = false, closeWindow = () => window.close() } = {}) {
  const isConfigured = await port.request("passbolt.addon.is-configured");
  if (isConfigured) {
    return true;
  }

  await port.request("passbolt.tabs.open-website-getting-started-page");
  if (detached) {
    await port.request("passbolt.active-tab.close");
  } else {
    closeWindow();
  }
  return false;
}

/**
 * Whether fingerprint login from the QuickAccess must go straight to the Passly login page
 * (Firefox, and Chrome on desktop Linux) instead of running WebAuthn in the popup.
 * @returns {boolean}
 */
export function shouldOpenPassboltPageForQuickAccessPasskey() {
  return BiometricAuthRuntimeService.usePassboltPageOrigin();
}

export async function openPassboltLoginPageForPasskey(port, { closeWindow = () => window.close() } = {}) {
  const trustedDomain = await port.request("passbolt.addon.get-domain");
  let locale = "uk-UA";
  try {
    locale = (await port.request("passbolt.locale.get"))?.locale || locale;
  } catch {
    // Keep the default locale if the background page cannot provide one.
  }
  const url = new URL("/auth/login", trustedDomain);
  url.searchParams.set("redirect", "/");
  url.searchParams.set("locale", locale || "uk-UA");
  const storage = (typeof browser !== "undefined" && browser.storage) || globalThis.chrome?.storage;
  await BiometricAuthFormService.preparePasskeyAutoLoginUrl(storage, url);
  const tabs = (typeof browser !== "undefined" && browser.tabs) || globalThis.chrome?.tabs;
  if (tabs?.create) {
    await tabs.create({ url: url.toString(), active: true });
  } else {
    window.open(url.toString(), "_blank");
  }
  closeWindow();
}

export function createRequestPassphraseClosingPort(
  port,
  { bootstrapFeature, bootstrapRequestId, detached = false, closeWindow = () => window.close() } = {},
) {
  if (detached || bootstrapFeature !== QUICKACCESS_FEATURE_REQUEST_PASSPHRASE || !bootstrapRequestId) {
    return port;
  }

  let pendingLoginPassphrase = null;
  let pendingLoginRememberMe = false;
  const closeAfterResponse = () => setTimeout(closeWindow, 100);
  const closeAfterPortResponse = (response) => {
    if (!response || typeof response.then !== "function") {
      closeAfterResponse();
      return;
    }

    return Promise.resolve(response)
      .catch(() => {})
      .then(closeAfterResponse);
  };

  return new Proxy(port, {
    get(target, property, receiver) {
      if (property === "request") {
        return async (message, ...args) => {
          const result = await target.request(message, ...args);
          if (message === MESSAGE_AUTH_LOGIN) {
            pendingLoginPassphrase = args[0];
            pendingLoginRememberMe = args[1];
          } else if (message === MESSAGE_AUTH_IS_MFA_REQUIRED && result === false && pendingLoginPassphrase) {
            const passphrase = pendingLoginPassphrase;
            const rememberMe = pendingLoginRememberMe;
            pendingLoginPassphrase = null;
            pendingLoginRememberMe = false;
            await target.emit(bootstrapRequestId, "SUCCESS", { passphrase, rememberMe });
            closeAfterResponse();
          }
          return result;
        };
      }

      if (property === "emit") {
        return (message, ...args) => {
          const result = target.emit(message, ...args);
          if (message === bootstrapRequestId) {
            closeAfterPortResponse(result);
          }
          return result;
        };
      }

      return Reflect.get(target, property, receiver);
    },
  });
}

function submitQuickAccessPassphrase(passphrase) {
  BiometricAuthFormService.fillPassphraseAndSubmit(
    ".quickaccess-login #passphrase",
    ".quickaccess-login .submit-wrapper button[type='submit']",
    passphrase,
    "The quickaccess passphrase form is not available.",
  );
}

function submitPassphraseDialog(passphrase) {
  BiometricAuthFormService.fillPassphraseAndSubmit(
    ".passphrase #passphrase",
    ".passphrase .submit-wrapper button[type='submit']",
    passphrase,
    "The passphrase dialog form is not available.",
  );
}

function BiometricQuickAccessActions({ port, options, detached }) {
  const [configuration, setConfiguration] = React.useState(null);
  const [enableOnLogin, setEnableOnLogin] = React.useState(false);
  const [error, setError] = React.useState("");
  const [isUnlocking, setIsUnlocking] = React.useState(false);
  const [portal, setPortal] = React.useState(null);

  React.useEffect(() => {
    let isMounted = true;
    const init = async () => {
      const storedConfiguration = await port.request("passbolt.biometric-auth.get-configuration");
      const compatibleConfiguration = await BiometricAuthRuntimeService.getCompatibleConfiguration(
        port,
        storedConfiguration,
      );
      if (isMounted) {
        setConfiguration(compatibleConfiguration);
      }
    };
    init().catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [port]);

  React.useEffect(() => {
    const findTarget = () => {
      const passphraseDialogTarget = document.querySelector(".passphrase .form-container");
      if (passphraseDialogTarget) {
        setPortal({ target: passphraseDialogTarget, type: "passphrase-dialog" });
        return;
      }

      const quickAccessLoginTarget = document.querySelector(".quickaccess-login .form-container");
      if (quickAccessLoginTarget) {
        setPortal({ target: quickAccessLoginTarget, type: "quickaccess-login" });
        return;
      }

      setPortal(null);
    };
    findTarget();
    const observer = new MutationObserver(() => {
      findTarget();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    options.enableOnLogin = enableOnLogin;
  }, [enableOnLogin, options]);

  const handleLogin = async () => {
    setError("");
    setIsUnlocking(true);
    try {
      if (portal?.type !== "passphrase-dialog" && shouldOpenPassboltPageForQuickAccessPasskey()) {
        await openPassboltLoginPageForPasskey(port, {
          closeWindow: detached ? () => {} : () => window.close(),
        });
        return;
      }
      const passphrase = await BiometricAuthRuntimeService.unlock(port, configuration);
      if (portal?.type === "passphrase-dialog") {
        submitPassphraseDialog(passphrase);
      } else {
        submitQuickAccessPassphrase(passphrase);
      }
    } catch (error) {
      console.error(error);
      const isUk = (await port.request("passbolt.locale.get").catch(() => ({})))?.locale?.startsWith("uk");
      setError(isUk ? "Не вдалося виконати вхід по відбитку пальця." : "Failed to sign in with fingerprint.");
      setIsUnlocking(false);
    }
  };

  if (!portal) {
    return null;
  }

  return createPortal(
    <div className="biometric-login-actions">
      {configuration ? (
        <button type="button" className="button primary big full-width" disabled={isUnlocking} onClick={handleLogin}>
          {isUnlocking ? "Розблокування..." : "Вхід по відбитку пальця"}
        </button>
      ) : (
        <div className="input checkbox biometric-login-enable">
          <input
            type="checkbox"
            name="biometric-login-enable"
            id="biometric-login-enable"
            checked={enableOnLogin}
            onChange={(event) => setEnableOnLogin(event.target.checked)}
          />
          <label htmlFor="biometric-login-enable">Увімкнути вхід по відбитку пальця на цьому пристрої</label>
        </div>
      )}
      {error && <div className="error-message">{error}</div>}
    </div>,
    portal.target,
  );
}

class QuickAccessErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("QuickAccess ErrorBoundary caught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: "20px",
            minWidth: "360px",
            minHeight: "260px",
            boxSizing: "border-box",
            fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
            color: "#333",
            background: "#fff",
          }}
        >
          <h3 style={{ color: "#d9534f", marginTop: 0, marginBottom: "8px", fontSize: "16px" }}>
            Помилка інтерфейсу Passly
          </h3>
          <p style={{ fontSize: "13px", margin: "0 0 12px 0", color: "#666" }}>
            Виникла неочікувана помилка при завантаженні вікна швидкого доступу.
          </p>
          <pre
            style={{
              fontSize: "11px",
              background: "#f8f9fa",
              border: "1px solid #e9ecef",
              padding: "8px",
              borderRadius: "4px",
              overflowX: "auto",
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
              maxHeight: "140px",
              margin: "0 0 12px 0",
            }}
          >
            {String(this.state.error?.stack || this.state.error?.message || this.state.error)}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "8px 16px",
              background: "#0070ba",
              color: "#fff",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
              fontSize: "13px",
              fontWeight: 500,
            }}
          >
            Перезавантажити
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("error", (event) => {
    console.error("QuickAccess uncaught window error:", event.error || event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    console.error("QuickAccess unhandled rejection:", event.reason);
  });
}

export async function main() {
  // The QuickAccess is only ever rendered as a top-level extension surface (toolbar popup or detached window).
  // If it is running inside a frame, a remote page has embedded it; refuse to initialise to prevent
  // clickjacking / UI redress of the QuickAccess UI.
  if (window.top !== window.self) {
    return;
  }
  const query = new URLSearchParams(window.location.search);
  const portname = query.get("passbolt") || "quickaccess";
  const port = new Port(portname);
  await port.connect();
  const biometricOptions = { enableOnLogin: false };
  const biometricAwarePort = BiometricAuthFormService.createBiometricAwarePort(port, biometricOptions, [
    {
      requestMessage: "passbolt.auth.login",
      option: "enableOnLogin",
    },
    {
      requestMessage: "passbolt.auth.login-offline",
      option: "enableOnLogin",
    },
    {
      requestMessage: "passbolt.keyring.private.checkpassphrase",
      option: "enableOnLogin",
    },
  ]);

  // Emit a success if the port is still connected
  port.on("passbolt.port.check", (requestId) => port.emit(requestId, "SUCCESS"));

  const storage = browser.storage;
  const domContainer = document.querySelector("#quickaccess-container");
  // Extract parameters from the url.
  const urlSearchParams = new URLSearchParams(window.location.search);
  const bootstrapFeature = urlSearchParams.get("feature");
  const bootstrapRequestId = urlSearchParams.get("requestId");
  const openerTabId = urlSearchParams.get("tabId");
  const detached = urlSearchParams.get("uiMode") === "detached";
  const quickAccessPort = createRequestPassphraseClosingPort(biometricAwarePort, {
    bootstrapFeature,
    bootstrapRequestId,
    detached,
  });

  const isConfigured = await ensureQuickAccessConfigured(port, { detached });
  if (!isConfigured) {
    return;
  }

  const root = createRoot(domContainer);
  root.render(
    <QuickAccessErrorBoundary>
      <ExtQuickAccess
        port={quickAccessPort}
        storage={storage}
        bootstrapFeature={bootstrapFeature}
        bootstrapRequestId={bootstrapRequestId}
        openerTabId={openerTabId}
        detached={detached}
      />
      <BiometricQuickAccessActions port={port} options={biometricOptions} detached={detached} />
    </QuickAccessErrorBoundary>,
  );
}

if (typeof document !== "undefined" && document.querySelector("#quickaccess-container")) {
  main();
}
