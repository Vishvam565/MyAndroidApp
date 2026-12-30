import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';

function readReleaseMetadata() {
  const src = fs.readFileSync(
    new URL('../src/services/releaseNotes.ts', import.meta.url),
    'utf8',
  );
  const releaseId =
    (src.match(/releaseId:\s*'([^']+)'/) || [])[1] ||
    `release-${new Date().toISOString().slice(0, 10)}`;
  const releaseTitle =
    (src.match(/releaseTitle:\s*'([^']+)'/) || [])[1] ||
    'A New AttendanceOS Update Is Available!';
  const firstNote =
    (src.match(/notes:\s*\[\s*'([^']+)'/) || [])[1] ||
    'Tap Update Now inside AttendanceOS to apply the latest improvements.';
  return { releaseId, releaseTitle, firstNote };
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = base64Url(signer.sign(serviceAccount.private_key));
  const jwt = `${header}.${claim}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth token request failed (${res.status})`);
  }
  const json = await res.json();
  return json.access_token;
}

async function main() {
  const rawCreds = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawCreds) {
    console.log('FIREBASE_SERVICE_ACCOUNT_JSON not set; skipping push notification delivery.');
    return;
  }

  const serviceAccount = JSON.parse(rawCreds);
  const projectId = serviceAccount.project_id;
  if (!projectId) {
    throw new Error('Service account JSON missing project_id');
  }

  const { releaseId, releaseTitle, firstNote } = readReleaseMetadata();
  const accessToken = await getGoogleAccessToken(serviceAccount);
  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

  // Prevent duplicate push notifications for the same releaseId.
  const markerUrl = `${firestoreBase}/systemReleases/${encodeURIComponent(releaseId)}`;
  const markerCheck = await fetch(markerUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (markerCheck.ok) {
    console.log(`Release ${releaseId} was already notified; skipping duplicate push.`);
    return;
  }

  const queryRes = await fetch(`${firestoreBase}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'devices', allDescendants: true }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'enabled' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
      },
    }),
  });

  if (!queryRes.ok) {
    throw new Error(`Firestore device query failed (${queryRes.status})`);
  }

  const rows = await queryRes.json();
  const targets = [];
  const seenTokens = new Set();

  for (const row of rows) {
    const doc = row.document;
    if (!doc?.fields) continue;
    const token = doc.fields.expoPushToken?.stringValue;
    const platform = doc.fields.platform?.stringValue;
    if (!token || platform !== 'android' || seenTokens.has(token)) continue;
    seenTokens.add(token);
    targets.push({ docName: doc.name, token });
  }

  if (targets.length === 0) {
    console.log('No registered Android device tokens found.');
    return;
  }

  const staleDocNames = [];
  for (let i = 0; i < targets.length; i += 100) {
    const batch = targets.slice(i, i + 100);
    const messages = batch.map((t) => ({
      to: t.token,
      sound: 'default',
      channelId: 'attendanceos-updates',
      title: releaseTitle,
      body: firstNote,
      data: {
        type: 'ota-update',
        releaseId,
        actionRoute: '/(tabs)/profile?openUpdate=1',
      },
    }));

    const pushRes = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    if (!pushRes.ok) {
      throw new Error(`Expo Push API failed (${pushRes.status})`);
    }
    const pushJson = await pushRes.json();
    const tickets = Array.isArray(pushJson.data) ? pushJson.data : [];
    tickets.forEach((ticket, idx) => {
      if (
        ticket?.status === 'error' &&
        ticket?.details?.error === 'DeviceNotRegistered' &&
        batch[idx]
      ) {
        staleDocNames.push(batch[idx].docName);
      }
    });
  }

  // Clean up unregistered/invalid tokens safely.
  for (const docName of staleDocNames) {
    await fetch(`https://firestore.googleapis.com/v1/${docName}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }

  // Record release marker so duplicate notifications are never sent for this releaseId.
  await fetch(markerUrl, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        releaseId: { stringValue: releaseId },
        notifiedAt: { stringValue: new Date().toISOString() },
        deviceCount: { integerValue: String(targets.length) },
      },
    }),
  });

  console.log(
    `Sent release notification ${releaseId} to ${targets.length} device(s); cleaned ${staleDocNames.length} stale token(s).`,
  );
}

main().catch((err) => {
  console.error('Release push failed:', err);
  process.exit(1);
});
