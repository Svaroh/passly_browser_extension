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

import { execFileSync } from "child_process";
import path from "path";

describe("passkeyProviderBridge behavioral test suite", () => {
  it("passes all real DOM and message flow behavioral assertions", () => {
    const scriptPath = path.resolve(__dirname, "../../../../../scripts/test-passkey-bridge-behavior.mjs");
    const output = execFileSync("node", [scriptPath], { encoding: "utf8" });
    const results = JSON.parse(output);
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.pass).toBe(true);
    }
  });
});
