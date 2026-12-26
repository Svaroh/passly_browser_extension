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
 * @since         6.1.30
 */

/**
 * Passly Biometric / Fingerprint Login — Local Cross-Platform Matrix
 *
 * Runs the full fingerprint login flow (scripts/test-biometric-e2e.js, which drives
 * a real Chrome with a CDP virtual platform authenticator) on the CURRENT machine.
 *
 * The matrix can only test the platform it is running on, so --platform is validated
 * against the host OS: asking for a platform that does not match the current machine is
 * a hard error, never a silent fallback into the wrong strict/tolerant mode.
 *
 * Platform expectations (always based on the HOST OS):
 *  - macOS:   everything must work. Any non-zero suite exit is a hard FAIL (exit 1).
 *  - Linux:   has known infrastructure issues (branded Chrome 137+ ignores
 *             --load-extension, missing Chrome for Testing on some distros/NixOS,
 *             headless + extension quirks). Environment/setup failures (suite exit 2)
 *             are reported as KNOWN ISSUES and tolerated; a real test regression
 *             (suite exit 1) is still fatal. --strict makes even known issues fatal.
 *  - Windows: treated like Linux.
 *
 * Suite exit codes interpreted here:
 *  - 0: passed.
 *  - 1: a genuine test regression (fatal on every platform).
 *  - 2: environment/setup problem (fatal on macOS; tolerated on Linux/Windows unless --strict).
 *
 * Chrome resolution uses e2e/common/platform-chrome.js (prefers Chromium / Chrome for
 * Testing, which support --load-extension) and is passed to the biometric suite via
 * the CHROME_BIN environment variable.
 *
 * Usage:
 *   node e2e/biometric-matrix.e2e.js [--platform=mac|linux|windows|auto] [--strict]
 */

const { spawn } = require('child_process');
const path = require('path');
const { getChromeExecutable } = require('./common/platform-chrome');

const BIOMETRIC_SUITE = path.resolve(__dirname, '../scripts/test-biometric-e2e.js');
const VALID_PLATFORMS = ['mac', 'linux', 'windows'];

function parseArgs() {
  const args = process.argv.slice(2);
  let platform = 'auto';
  let strict = false;
  for (const a of args) {
    if (a.startsWith('--platform=')) platform = a.split('=')[1].toLowerCase();
    if (a === '--strict') strict = true;
  }
  return { platform, strict };
}

function detectPlatform() {
  switch (process.platform) {
    case 'darwin':
      return 'mac';
    case 'linux':
      return 'linux';
    case 'win32':
      return 'windows';
    default:
      return 'unknown';
  }
}

function runBiometricSuite(chromeBin) {
  return new Promise((resolve) => {
    const env = { ...process.env, CHROME_BIN: chromeBin };
    const proc = spawn('node', [BIOMETRIC_SUITE], { stdio: 'inherit', env });
    proc.on('close', (code) => resolve(code));
    proc.on('error', (err) => resolve({ error: err.message }));
  });
}

async function main() {
  const { platform: requested, strict } = parseArgs();
  const hostPlatform = detectPlatform();

  // Reject an invalid --platform value instead of letting it fall through to a branch.
  if (requested !== 'auto' && !VALID_PLATFORMS.includes(requested)) {
    console.error(`[FATAL] Invalid --platform value: "${requested}". Supported: ${VALID_PLATFORMS.join(', ')}, auto.`);
    process.exit(1);
  }

  // The matrix drives a real browser on the current machine, so it can only test that
  // machine's platform. Refuse a requested platform that does not match the host rather
  // than silently running the wrong strict/tolerant mode.
  if (requested !== 'auto' && requested !== hostPlatform) {
    console.error(
      `[FATAL] --platform=${requested} does not match the host OS (${hostPlatform}). ` +
      'The biometric matrix runs on the current machine and can only test that platform. ' +
      'Use --platform=auto (or omit it) to test the host, or run this on a ' +
      `${requested} machine.`
    );
    process.exit(1);
  }

  const platform = requested === 'auto' ? hostPlatform : requested;

  console.log('================================================================');
  console.log('  Passly Biometric / Fingerprint Login — Local Matrix');
  console.log(`  Platform: ${platform.toUpperCase()}${requested === 'auto' ? ' (auto-detected)' : ''}${strict ? ' [STRICT]' : ''}`);
  console.log('================================================================\n');

  if (platform === 'unknown') {
    console.error(`[FATAL] Cannot detect platform (process.platform=${process.platform}). Pass --platform=mac|linux|windows.`);
    process.exit(1);
  }

  let chromeBin;
  try {
    chromeBin = getChromeExecutable();
    console.log(`[Chrome] Resolved binary: ${chromeBin}`);
  } catch (err) {
    console.error(`[FATAL] Could not resolve a Chrome/Chromium binary: ${err.message}`);
    process.exit(1);
  }

  console.log(`[Suite] Running ${BIOMETRIC_SUITE}\n`);
  const code = await runBiometricSuite(chromeBin);
  const exitCode = typeof code === 'number' ? code : 1;

  console.log('\n----------------------------------------------------------------');
  if (exitCode === 0) {
    console.log(`  ✓ ${platform.toUpperCase()} BIOMETRIC MATRIX: PASSED`);
    console.log('----------------------------------------------------------------\n');
    process.exit(0);
  }

  // Exit code 2 = environment/setup failure. On macOS that is still a hard failure
  // (macOS must fully work). On Linux/Windows it is the documented known-issues case.
  if (exitCode === 2 && platform !== 'mac') {
    console.log(`  ⚠ ${platform.toUpperCase()} BIOMETRIC MATRIX: COMPLETED WITH KNOWN ISSUES`);
    console.log('    Exit code 2 (environment/setup) from the biometric suite.');
    console.log('    Linux/Windows fingerprint runs have documented problems:');
    console.log('      - Branded Google Chrome 137+ ignores --load-extension (use Chromium / Chrome for Testing).');
    console.log('      - Chrome for Testing may be missing on some distros / NixOS.');
    console.log('      - Headless + extension + WebAuthn virtual authenticator quirks.');
    console.log('    The full flow is verified on macOS and on BrowserStack cloud (macOS).');
    if (strict) {
      console.log('    --strict was passed, so this is treated as a fatal failure.');
      console.log('----------------------------------------------------------------\n');
      process.exit(1);
    }
    console.log('    Re-run with --strict to treat known issues as fatal.');
    console.log('----------------------------------------------------------------\n');
    process.exit(0);
  }

  // Any other non-zero exit is fatal:
  //  - macOS with any non-zero exit (must fully work), or
  //  - exit code 1 (a genuine test regression) on any platform, or
  //  - an unexpected exit code.
  console.log(`  ✗ ${platform.toUpperCase()} BIOMETRIC MATRIX: FAILED`);
  if (platform === 'mac') {
    console.log('    macOS must fully work; any failure is fatal.');
  } else {
    console.log('    This is a real test regression (or an unexpected exit), not a tolerated known issue.');
    console.log('    Known-issues tolerance only covers environment/setup failures (suite exit 2).');
  }
  console.log('----------------------------------------------------------------\n');
  process.exit(1);
}

main().catch((err) => {
  console.error('\n[FATAL ERROR in Biometric Matrix]:', err.message);
  process.exit(1);
});
