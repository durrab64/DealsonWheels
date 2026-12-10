/**
 * Admin bootstrap script.
 *
 * Usage (server-side only, requires Firebase Admin SDK credentials):
 *   node scripts/bootstrap-admin.js <FIREBASE_AUTH_UID>
 *
 * Safety:
 * - Requires explicit UID argument.
 * - Verifies the user exists in Firebase Auth.
 * - Sets only the `admin: true` custom claim.
 * - Requires operator confirmation (type 'yes').
 * - Never accepts admin privilege from client code.
 * - Never commits credentials.
 *
 * Prerequisites:
 * - GOOGLE_APPLICATION_CREDENTIALS env var pointing to service account key.
 * - Or running in a Google Cloud environment with default credentials.
 */

const admin = require('firebase-admin');

const uid = process.argv[2];

if (!uid) {
  console.error('Usage: node bootstrap-admin.js <FIREBASE_AUTH_UID>');
  process.exit(1);
}

// Verify project identity
const expectedProject = process.env.FIREBASE_PROJECT_ID || 'dealsonwheels-92e55';
const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || expectedProject;
if (projectId !== expectedProject) {
  console.error(`Project mismatch: expected ${expectedProject}, got ${projectId}`);
  process.exit(1);
}

admin.initializeApp();

async function main() {
  // Verify user exists
  let user;
  try {
    user = await admin.auth().getUser(uid);
  } catch (err) {
    console.error(`User not found: ${uid} (${err.message})`);
    process.exit(1);
  }

  console.log(`Found user: ${user.email || user.uid}`);
  console.log('Current claims:', JSON.stringify(user.customClaims || {}));

  // Require confirmation
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  rl.question('Set admin claim for this user? (type "yes" to confirm): ', async (answer) => {
    rl.close();
    if (answer.trim().toLowerCase() !== 'yes') {
      console.log('Aborted.');
      process.exit(0);
    }

    // Preserve existing claims while adding admin
    const existingClaims = user.customClaims || {};
    const updatedClaims = { ...existingClaims, admin: true };
    await admin.auth().setCustomUserClaims(uid, updatedClaims);
    console.log(`Admin claim set for ${uid}.`);
    console.log('User must sign out and sign back in for the claim to take effect.');
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
