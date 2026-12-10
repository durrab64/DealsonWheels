/**
 * CP5.3 Rules Test Runner
 *
 * Starts the Firebase Firestore Emulator, runs the security rules tests
 * against it, then shuts the emulator down.
 */

import { spawn } from 'child_process';
import { execSync } from 'child_process';
import { readFileSync } from 'fs';

const PROJECT_ID = 'demo-test';
const EMULATOR_PORT = 8080;
const RULES_PATH = 'firestore.rules';

function waitForEmulator(maxAttempts = 30, delayMs = 1000) {
    for (let i = 0; i < maxAttempts; i++) {
        try {
            const res = execSync(
                `curl -s http://localhost:${EMULATOR_PORT}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
                { timeout: 2000, stdio: ['pipe', 'pipe', 'pipe'] }
            );
            if (res) return true;
        } catch {
            // Emulator not ready yet
        }
        // Sleep
        const start = Date.now();
        while (Date.now() - start < delayMs) {}
    }
    return false;
}

async function main() {
    console.log('Starting Firestore Emulator...');

    // Start the emulator
    const emulator = spawn('npx', [
        'firebase',
        'emulators:start',
        '--only',
        'firestore',
        '--project',
        PROJECT_ID,
    ], {
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: process.cwd(),
    });

    let emulatorLogs = '';
    emulator.stdout.on('data', (data) => {
        emulatorLogs += data.toString();
        process.stdout.write(data);
    });
    emulator.stderr.on('data', (data) => {
        emulatorLogs += data.toString();
        process.stderr.write(data);
    });

    // Wait for emulator to be ready
    console.log('Waiting for emulator to be ready...');
    const ready = waitForEmulator();
    if (!ready) {
        console.error('ERROR: Emulator did not start in time');
        emulator.kill();
        process.exit(1);
    }

    console.log('Emulator is running. Loading rules...');

    // Load rules into the emulator via the REST API
    const rulesContent = readFileSync(RULES_PATH, 'utf8');
    try {
        execSync(
            `curl -s -X PUT http://localhost:${EMULATOR_PORT}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/rules \
             -H "Content-Type: text/plain" \
             --data-binary "@${RULES_PATH}"`,
            { timeout: 10000, stdio: ['pipe', 'pipe', 'pipe'] }
        );
        console.log('Rules loaded successfully.');
    } catch (err) {
        console.error('ERROR: Failed to load rules:', err.message);
        emulator.kill();
        process.exit(1);
    }

    console.log('Running security rules tests...');

    // Run vitest
    let testResult;
    try {
        testResult = execSync(
            'npx vitest run src/data/firestore.rules.test.js',
            { timeout: 120000, stdio: ['pipe', 'pipe', 'pipe'] }
        );
        process.stdout.write(testResult);
    } catch (err) {
        process.stdout.write(err.stdout || '');
        process.stderr.write(err.stderr || '');
        console.error('\nTests failed.');
        emulator.kill();
        process.exit(1);
    }

    console.log('All tests passed. Shutting down emulator...');
    emulator.kill();
    process.exit(0);
}

main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});
