import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createPermissionPolicy } = createRequire(import.meta.url)('../electron/permissions.cjs');
const appUrl = 'http://127.0.0.1:4321';
const own = { isMainFrame: true, requestingUrl: appUrl + '/', mediaTypes: ['audio'] };
const contents = { isDestroyed: () => false, getURL: () => appUrl + '/' };
const setup = (allow = true) => {
  let mic = 0, screen = 0, sources = 0;
  const policy = createPermissionPolicy({ appUrl, confirmMicrophone: async () => { mic++; return allow; }, confirmScreen: async () => { screen++; return allow; }, getScreens: async () => { sources++; return ['primary-screen']; } });
  return { policy, calls: () => [mic, screen, sources] };
};
test('Only explicit top-level U1 audio requests can prompt', async () => {
  const { policy, calls } = setup();
  for (const details of [{}, { ...own, isMainFrame: false }, { ...own, requestingUrl: 'https://external.example/' }, { ...own, mediaTypes: ['audio', 'video'] }, { ...own, mediaTypes: [] }, { ...own, mediaTypes: ['video'] }]) {
    assert.equal(await policy.request(contents, 'media', details), false);
  }
  assert.equal(policy.check(contents, 'media', appUrl, own), false);
  assert.equal(await policy.request(contents, 'media', own), true);
  assert.deepEqual(calls(), [1, 0, 0]);
});
test('Denied or navigated microphone requests do not retain consent', async () => {
  assert.equal(await setup(false).policy.request(contents, 'media', own), false);
  let url = appUrl + '/';
  const holder = { isDestroyed: () => false, getURL: () => url };
  const policy = createPermissionPolicy({ appUrl, confirmMicrophone: async () => { url = 'https://external.example/'; return true; } });
  assert.equal(await policy.request(holder, 'media', own), false);
});
test('Only a user-initiated top-level video-only screen request may invoke fallback consent', async () => {
  const frame = { url: appUrl + '/', get top() { return this; } };
  const request = { frame, securityOrigin: appUrl, userGesture: true, videoRequested: true, audioRequested: false };
  const { policy, calls } = setup();
  for (const change of [{ userGesture: false }, { audioRequested: true }, { securityOrigin: 'https://external.example' }, { frame: { ...frame, top: null } }]) {
    assert.deepEqual(await policy.screen({ ...request, ...change }), {});
  }
  assert.deepEqual(await policy.screen(request), { video: 'primary-screen' });
  assert.deepEqual(calls(), [0, 1, 1]);
  const denied = setup(false);
  assert.deepEqual(await denied.policy.screen(request), {});
  assert.deepEqual(denied.calls(), [0, 1, 0]);
});
test('Routine permission checks refuse untrusted and missing content', async () => {
  const { policy } = setup();
  assert.equal(policy.check(contents, 'notifications', appUrl, own), true);
  assert.equal(policy.check(null, 'notifications', appUrl, own), false);
  assert.equal(policy.check(contents, 'notifications', 'https://external.example', own), false);
  assert.equal(policy.check(contents, 'notifications', appUrl, { ...own, isMainFrame: false }), false);
  assert.equal(await policy.request(contents, 'display-capture', { ...own, mediaTypes: ['video'] }), true);
  assert.equal(await policy.request(contents, 'display-capture', { ...own, mediaTypes: ['video', 'audio'] }), false);
});
test('Screen consent is invalidated if the frame changes while the prompt is open', async () => {
  const frame = { url: appUrl + '/', get top() { return this; } };
  let collected = false;
  const policy = createPermissionPolicy({ appUrl, confirmScreen: async () => { frame.url = 'https://external.example/'; return true; }, getScreens: async () => { collected = true; return ['source']; } });
  assert.deepEqual(await policy.screen({ frame, securityOrigin: appUrl, userGesture: true, videoRequested: true, audioRequested: false }), {});
  assert.equal(collected, false);
});
