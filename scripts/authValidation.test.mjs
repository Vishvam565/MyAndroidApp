import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  formatFirebaseAuthError,
  validateAuthCredentials,
} from '../src/services/authValidation.ts';

describe('authValidation input and Firebase error handling', () => {
  it('validates email format, password length, and confirm password matching', () => {
    assert.equal(validateAuthCredentials('', 'secret12'), 'Please enter your email address.');
    assert.equal(validateAuthCredentials('bad-email', 'secret12'), 'Please enter a valid email address.');
    assert.equal(validateAuthCredentials('student@nit.edu', ''), 'Please enter your password.');
    assert.equal(
      validateAuthCredentials('student@nit.edu', '12345'),
      'Password must be at least 6 characters.',
    );
    assert.equal(
      validateAuthCredentials('student@nit.edu', 'secret12', { confirmPassword: 'mismatch' }),
      'Passwords do not match.',
    );
    assert.equal(
      validateAuthCredentials(' student@nit.edu ', 'secret12', { confirmPassword: 'secret12' }),
      null,
    );
    assert.equal(
      validateAuthCredentials('student@nit.edu', '', { requirePassword: false }),
      null,
    );
  });

  it('maps Firebase error codes including wrong password, network failures, and unconfigured providers', () => {
    assert.equal(
      formatFirebaseAuthError({ code: 'auth/invalid-credential' }),
      'Incorrect email or password.',
    );
    assert.equal(
      formatFirebaseAuthError({ code: 'auth/invalid-email' }),
      'Please enter a valid email address.',
    );
    assert.equal(
      formatFirebaseAuthError({ code: 'auth/network-request-failed' }),
      'Network unavailable. Check your internet connection or continue offline.',
    );
    assert.match(
      formatFirebaseAuthError({ code: 'auth/operation-not-allowed' }),
      /unavailable for Cloud Sync/i,
    );
    assert.match(
      formatFirebaseAuthError({ code: 'auth/configuration-not-found' }),
      /unavailable for Cloud Sync/i,
    );
    assert.match(
      formatFirebaseAuthError({ code: 'auth/requires-recent-login' }),
      /re-enter your password/i,
    );
  });
});
