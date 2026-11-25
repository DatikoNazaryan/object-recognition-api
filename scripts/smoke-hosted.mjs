import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const origin = 'https://smart-sight-api.onrender.com';
const suffix = crypto.randomUUID();
const credentials = { email: `deployment-check-${suffix}@example.invalid`, password: crypto.randomBytes(24).toString('hex') };
let token;
let recognitionId;
const request = async (route, options = {}) => {
  const response = await fetch(origin + route, {
    ...options,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(`${route} returned HTTP ${response.status}`);
  return response;
};
const postJson = (route, data) => request(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
// A valid 1x1 PNG; no personal photos are involved in this check.
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
let avatarPath;
try {
  assert.equal((await (await request('/health')).json()).status, 'ok');
  const registered = await (await postJson('/api/auth/register', { name: 'Deployment Check', ...credentials })).json();
  token = registered.token;
  assert.ok(token);
  const loggedIn = await (await postJson('/api/auth/login', credentials)).json();
  assert.equal(loggedIn.user.id, registered.user.id);
  token = loggedIn.token;
  const form = new FormData();
  form.set('name', `Deployment Check ${suffix}`);
  form.set('confidence', '99');
  form.set('image', new Blob([image], { type: 'image/png' }), 'check.png');
  const saved = await (await request('/api/recognitions', { method: 'POST', body: form })).json();
  recognitionId = saved.recognition.id;
  const downloaded = Buffer.from(await (await request(saved.recognition.imageUrl)).arrayBuffer());
  assert.deepEqual(downloaded, image);
  const history = await (await request(`/api/recognitions?search=${encodeURIComponent(suffix)}`)).json();
  assert.ok(history.recognitions.some(item => item.id === recognitionId));
  const avatarForm = new FormData();
  avatarForm.set('avatar', new Blob([image], { type: 'image/png' }), 'avatar.png');
  const avatar = await (await request('/api/auth/me/avatar', { method: 'POST', body: avatarForm })).json();
  avatarPath = avatar.user.avatar;
  assert.deepEqual(Buffer.from(await (await request(avatarPath)).arrayBuffer()), image);
  await request(`/api/recognitions/${recognitionId}`, { method: 'DELETE' });
  recognitionId = undefined;
  const deletedImage = await fetch(origin + saved.recognition.imageUrl);
  assert.equal(deletedImage.status, 404);
  console.log('Hosted health, registration, login, history, recognition upload/download/delete and avatar checks passed.');
} finally {
  if (token) {
    if (recognitionId) await request(`/api/recognitions/${recognitionId}`, { method: 'DELETE' });
    await request('/api/auth/me', { method: 'DELETE' });
    if (avatarPath) assert.equal((await fetch(origin + avatarPath)).status, 404);
    console.log('Temporary test account and images removed.');
  }
}
