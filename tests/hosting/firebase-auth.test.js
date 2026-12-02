const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const test = require('node:test');
const admin = require('firebase-admin');
const jwt = require('jsonwebtoken');
const authService = require('../../src/modules/auth/auth.service');

test('Firebase verifies the configured project with no service-account file', async () => {
  process.env.FIREBASE_PROJECT_ID = 'airlux-test';
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '/etc/secrets/missing-firebase-test-account.json';

  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const wrongProjectToken = jwt.sign({}, privateKey, {
    algorithm: 'RS256',
    keyid: 'test-key',
    audience: 'another-project',
    issuer: 'https://securetoken.google.com/another-project',
    subject: 'test-user',
    expiresIn: '1h',
  });

  try {
    await assert.rejects(authService.googleAuth('invalid-token'), { code: 'auth/argument-error' });
    await assert.rejects(authService.googleAuth(wrongProjectToken), /incorrect.*aud.*claim/);
  } finally {
    if (admin.apps.length) await admin.app().delete();
  }
});
