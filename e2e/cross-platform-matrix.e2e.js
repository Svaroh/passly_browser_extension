/**
 * Passly Extension Cross-Platform Matrix Test Suite
 * Validates extension & backend functionality across Windows, Linux & MAC.
 *
 * How each platform is verified:
 *  - Windows: BrowserStack Automate cloud (Windows 11 / Chrome) — web + biometric foundation.
 *  - MAC:     BrowserStack Automate cloud (macOS Sonoma / Chrome) — web + biometric foundation,
 *             plus the full local biometric flow when the host itself is macOS.
 *  - Linux:   Native headless Chrome CDP (clean profile, multi-target audit) plus the full
 *             local biometric flow when the host itself is Linux.
 *
 * The local steps (first-load audit and the biometric matrix) drive a real browser on the
 * CURRENT machine, so the local biometric step only runs for the platform that matches the
 * host OS. Cloud steps (BrowserStack) run regardless of the host. The biometric matrix
 * enforces this itself and rejects a --platform that does not match the host.
 *
 * Console-error policy: the first-load audit asserts ZERO console errors and unhandled
 * exceptions. The biometric matrix additionally tolerates documented Linux/Windows
 * environment issues (see e2e/biometric-matrix.e2e.js) unless --strict.
 */

const { spawn } = require('child_process');
const path = require('path');

const EXT_DIR = path.resolve(__dirname, '..');
const BS_RUNNER = path.resolve(EXT_DIR, '../server-infra/e2e/browserstack/run-browserstack-web.js');
const BS_BIOMETRIC_RUNNER = path.resolve(EXT_DIR, '../server-infra/e2e/browserstack/run-browserstack-biometric.js');
const FIRST_LOAD_TEST = path.resolve(__dirname, 'first-load.e2e.js');
const BIOMETRIC_MATRIX = path.resolve(__dirname, 'biometric-matrix.e2e.js');

function detectHostPlatform() {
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

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: 'inherit' });
    proc.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`Command ${cmd} ${args.join(' ')} exited with code ${code}`));
    });
    proc.on('error', reject);
  });
}

async function main() {
  console.log('================================================================');
  console.log('  Passly Cross-Platform Matrix E2E Test Suite');
  console.log('  Target Platforms: Windows, Linux & MAC');
  console.log('================================================================\n');

  const args = process.argv.slice(2);
  let requestedPlatform = 'all';
  for (const a of args) {
    if (a.startsWith('--platform=')) {
      requestedPlatform = a.split('=')[1].toLowerCase();
    }
  }

  const platforms = requestedPlatform === 'all'
    ? ['linux', 'windows', 'mac']
    : [requestedPlatform];

  const hostPlatform = detectHostPlatform();
  console.log(`Executing platforms: ${platforms.map(p => p.toUpperCase()).join(', ')}`);
  console.log(`Host OS: ${hostPlatform.toUpperCase()} (local steps only run for the matching platform)\n`);

  for (const p of platforms) {
    console.log(`\n>>> STARTING VALIDATION FOR PLATFORM: ${p.toUpperCase()} <<<`);
    if (p === 'linux') {
      // Native clean-profile CDP test suite with 0 console errors (a general Chrome run,
      // not Linux-specific, so it executes on any host).
      await runCommand('node', [FIRST_LOAD_TEST]);
      // The local biometric flow drives a real browser on THIS machine, so it only runs when
      // the host is Linux; on other hosts the matrix would reject --platform=linux.
      if (hostPlatform === 'linux') {
        console.log('\n--- Fingerprint login (local, Linux known-issues mode) ---');
        await runCommand('node', [BIOMETRIC_MATRIX, '--platform=linux']);
      } else {
        console.log(`\n--- Fingerprint login (local): SKIPPED (host is ${hostPlatform}, not linux) ---`);
      }
    } else if (p === 'windows') {
      // Run Windows 11 BrowserStack Automate session with 0 console errors
      await runCommand('node', [BS_RUNNER, '--platform=windows']);
      // Fingerprint login foundation on Windows cloud (graceful degradation expected)
      console.log('\n--- Fingerprint login (BrowserStack cloud, Windows) ---');
      await runCommand('node', [BS_BIOMETRIC_RUNNER, '--platform=windows']);
    } else if (p === 'mac') {
      // Run macOS Sonoma BrowserStack Automate session with 0 console errors
      await runCommand('node', [BS_RUNNER, '--platform=mac']);
      // Fingerprint login foundation on macOS cloud
      console.log('\n--- Fingerprint login (BrowserStack cloud, macOS) ---');
      await runCommand('node', [BS_BIOMETRIC_RUNNER, '--platform=mac']);
      // The full local fingerprint flow drives a real browser on THIS machine, so it only
      // runs when the host is macOS; on other hosts the matrix would reject --platform=mac.
      if (hostPlatform === 'mac') {
        console.log('\n--- Fingerprint login (local, macOS) ---');
        await runCommand('node', [BIOMETRIC_MATRIX, '--platform=mac']);
      } else {
        console.log(`\n--- Fingerprint login (local): SKIPPED (host is ${hostPlatform}, not mac) ---`);
      }
    } else {
      throw new Error(`Unsupported platform: ${p}`);
    }
    console.log(`>>> PLATFORM ${p.toUpperCase()} VALIDATION COMPLETED <<<\n`);
  }

  console.log('================================================================');
  console.log('  CROSS-PLATFORM MATRIX COMPLETED');
  console.log('  First-load audits: zero console errors. Biometric: see per-platform results above.');
  console.log('================================================================\n');
}

main().catch(err => {
  console.error('\n[FATAL ERROR in Cross-Platform Matrix]:', err.message);
  process.exit(1);
});
