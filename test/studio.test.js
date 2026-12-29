import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { serverFor } from '../server.js';
import { example, planSeries, write } from '../story.js';
import { Studio } from '../studio.js';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'shotagent-test-'));
  let studio = new Studio(directory);
  t.after(() => {
    studio.db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    get studio() { return studio; },
    restart() {
      studio.db.close();
      studio = new Studio(directory);
    },
  };
}

function project(f, count = 1, idea = example) {
  const { id, jobId } = f.studio.create({ idea, count });
  const state = () => f.studio.snapshot(id);
  const head = slot => state().revisions.find(r => r.current && r.slot === slot);
  const report = slot => state().evaluations.find(r => r.current && r.slot === slot);
  const act = (action, slot, changes) => f.studio.act(id, { action, revision: head(slot).id, changes });
  const approve = (...slots) => f.studio.act(id, { action: 'approve', ids: slots.map(slot => head(slot).id) });
  const all = type => state().revisions.filter(r => r.current && r.slot.startsWith(`${type}:`)).map(r => r.slot);
  const file = rev => f.studio.file(id, rev.id);
  async function complete(job) {
    const result = await f.studio.perform(job);
    assert.equal(f.studio.finish(job, result), true);
    return result;
  }
  async function drain() {
    let job;
    while ((job = f.studio.claim())) await complete(job);
  }
  return { id, jobId, state, head, report, act, approve, all, file, complete, drain };
}

// Decode actual MP4 frames rather than just comparing the export manifest.
function pixels(file, filter = 'scale=24:14') {
  return execFileSync(ffmpeg.path, ['-loglevel', 'error', '-i', file, '-vf', filter,
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true });
}

test('park arc, out-of-order renders, ordered video, isolated drift repair and reference replacement', async t => {
  const f = fixture(t);
  const { state, head, report, act, approve, all, file, complete, drain, jobId } = project(f, 3);
  assert.equal(state().jobs[0].id, jobId);
  assert.equal(state().jobs[0].status, 'queued');
  await drain();
  const episodes = head('series').body.episodes;
  assert.deepEqual(episodes.map(e => e.prior), [[], [episodes[0].fact], [episodes[0].fact, episodes[1].fact]]);
  assert.match(episodes[0].fact, /still head/);
  assert.match(episodes[1].brief, /practises/);
  assert.match(episodes[2].brief, /match/);
  assert.equal(all('scene').length, 6);
  assert.equal(head('plan:1:1').body.scene, head('plan:1:2').body.scene);
  assert.equal(head('plan:1:1').body.end, head('plan:1:2').body.start);
  assert.equal(state().progress.frames, 9);
  for (const slot of all('frame')) {
    for (const key of ['lead', 'place']) {
      const ref = head(`asset:${key}`);
      assert.ok(ref.approved && head(slot).inputs.includes(ref.id));
    }
  }
  assert.equal(all('clip').length, 0);
  approve(...all('frame'));
  const first = f.studio.claim(), second = f.studio.claim();
  assert.equal(f.studio.claim(), null, 'two claims per project');
  await complete(second);
  await complete(first);
  await drain();
  assert.deepEqual(all('clip').slice(0, 2), ['clip:1:2', 'clip:1:1']);
  assert.equal(all('export').length, 0);
  approve(...all('clip'));
  await drain();
  for (let ep = 1; ep <= 3; ep++) {
    const clips = [1, 2, 3].map(n => head(`clip:${ep}:${n}`));
    const output = head(`export:${ep}`);
    assert.deepEqual(output.body.timeline, clips.map(r => r.id));
    const actual = pixels(file(output));
    assert.equal(actual.length, 7 * 12 * 24 * 14 * 3);
    assert.ok(actual.equals(Buffer.concat(clips.map(r => pixels(file(r))))), `Episode ${ep} has ordered decoded frames`);
  }
  const before = state().revisions;
  const original = head('clip:1:1');
  act('defect', original.slot);
  await drain();
  assert.equal(head('export:1'), undefined);
  const bad = head(original.slot);
  assert.match(bad.issue, /shirt/);
  const blocked = report(bad.slot);
  assert.equal(blocked.decision, 'block');
  assert.equal(blocked.score, 0.5);
  assert.equal(blocked.checks[0].atMs, 1000);
  assert.equal(blocked.expected, report('frame:1:1').observed);
  assert.notEqual(blocked.observed, blocked.expected);
  assert.deepEqual(blocked.revisionIds, [bad.id, ...original.inputs]);
  assert.deepEqual(bad.inputs, original.inputs);
  assert.throws(() => approve(bad.slot), /clean/);
  const shirt = rev => pixels(file(rev), 'crop=16:16:332:310,scale=2:2');
  const drift = shirt(bad);
  assert.equal(drift.length, 24 * 12);
  for (let i = 0; i < 24; i++) {
    const red = drift[i * 12], blue = drift[i * 12 + 2];
    assert.ok(i < 12 ? red < 80 && blue > 150 : red > 200 && blue > 120, `shirt at frame ${i}`);
  }
  act('retry', bad.slot);
  await drain();
  const repaired = head(original.slot);
  assert.equal(report(repaired.slot).decision, 'pass');
  assert.equal(report(repaired.slot).score, 1);
  assert.deepEqual(state().evaluations.find(r => r.revisionIds[0] === bad.id), { ...blocked, current: false });
  assert.ok(shotClean(repaired));
  assert.ok(shotClean(original));
  function shotClean(rev) { return !rev.issue && shirt(rev).every((byte, i) => i % 3 !== 0 || byte < 80); }
  approve(repaired.slot);
  await drain();
  assert.equal(head('export:1').version, 2);
  assert.equal(head('export:1').inputs[0], repaired.id);
  for (const rev of before.filter(r => !['clip:1:1', 'export:1'].includes(r.slot))) assert.equal(head(rev.slot).id, rev.id);

  const ref = head('asset:guide');
  const affected = ['frame:1:2', 'frame:1:3', 'clip:1:2', 'clip:1:3', 'export:1'];
  assert.deepEqual(state().impact[ref.id].sort(), affected.sort());
  const archived = head('frame:1:2');
  const oldBytes = readFileSync(file(archived));
  act('replaceAsset', ref.slot, { description: 'Violet seam marker', color: '#a740ff' });
  await drain();
  const changed = head('frame:1:2');
  assert.equal(head(ref.slot).version, 2);
  assert.ok(changed.inputs.includes(head(ref.slot).id));
  assert.ok(!changed.approved && !head('clip:1:2') && !head('export:1'));
  assert.equal(head('clip:1:1').id, repaired.id);
  assert.equal(head('export:2').version, 1);
  assert.ok(state().revisions.find(r => r.id === archived.id).approved);
  assert.ok(oldBytes.equals(readFileSync(file(archived))));
  assert.ok(!oldBytes.equals(readFileSync(file(changed))));
});

test('story eval follows edited scenes, explains early reveals and keeps previous reports', async t => {
  const f = fixture(t);
  const { state, head, act, report, complete } = project(f, 3);
  await complete(f.studio.claim());
  const first = head('scene:1:1');
  const clean = report('story:1');
  const second = report('story:2');
  assert.equal(clean.score, 1);
  const future = head('series').body.episodes[1].fact;
  act('editScene', first.slot, { ...first.body, dialogue: `Narrator: ${future}` });
  const edited = report('story:1');
  assert.equal(edited.decision, 'review');
  assert.equal(edited.score, 0.75);
  assert.ok(edited.checks.some(c => c.outcome === 'review' && c.evidence.includes(future)));
  assert.deepEqual(edited.revisionIds, [head('series').id, head(first.slot).id, head('scene:1:2').id]);
  assert.deepEqual(report('story:2'), second);
  assert.deepEqual(state().evaluations.filter(r => !r.current), [{ ...clean, current: false }]);
  f.restart();
  assert.deepEqual(report('story:1'), edited);
  act('editScene', first.slot, head('scene:1:2').body);
  const problems = report('story:1').checks.filter(c => c.outcome === 'review').map(c => c.rule);
  assert.deepEqual(problems, ['Scene progression', 'Dialogue']);
  act('editScene', first.slot, first.body);
  assert.equal(report('story:1').decision, 'pass');
  assert.equal(report('story:1').score, 1);
});

test('visual eval uses the approved replacement colour and detects drift without a fault flag', async t => {
  const f = fixture(t);
  const { act, approve, head, report, drain } = project(f);
  await drain();
  const color = '#32ac78';
  act('replaceAsset', 'asset:lead', { description: 'Green shirt', color });
  await drain();
  assert.equal(report('frame:1:2').expected, color);
  assert.equal(report('frame:1:2').decision, 'pass');
  approve('frame:1:2');
  await drain();
  assert.equal(report('clip:1:2').expected, color);
  assert.equal(report('clip:1:2').score, 1);

  const render = f.studio.media.clip;
  t.mock.method(f.studio.media, 'clip', (project, frame, plan, defect, file) => {
    assert.equal(defect, false);
    return render(project, frame, plan, true, file);
  });
  act('retry', 'clip:1:2');
  await drain();
  assert.equal(report('clip:1:2').decision, 'block');
  assert.equal(report('clip:1:2').checks[0].atMs, 1500);
  assert.ok(head('clip:1:2').issue);
});

test('failed and interrupted clip jobs survive restart; duplicate and late writes cannot change selection', async t => {
  const f = fixture(t);
  const { id, act, approve, head, report, state, complete, drain, file } = project(f);
  await drain();
  approve('frame:1:1', 'frame:1:2');
  act('fail', 'frame:1:3');
  await complete(f.studio.claim());
  const saved = head('clip:1:1');
  const savedReport = report(saved.slot);
  const interrupted = f.studio.claim();
  const failed = f.studio.claim();
  await assert.rejects(f.studio.perform(failed), error => {
    f.studio.fail(failed, error);
    return /Simulated/.test(error.message);
  });
  f.restart();
  assert.ok(readFileSync(file(saved)).length > 0);
  assert.equal(head(saved.slot).id, saved.id);
  assert.deepEqual(report(saved.slot), savedReport);
  assert.equal(state().jobs.find(j => j.id === failed.id).status, 'failed');
  const resumed = f.studio.claim();
  assert.equal(resumed.id, interrupted.id);
  assert.notEqual(resumed.lease, interrupted.lease);
  assert.equal(f.studio.finish(interrupted, []), false);
  await complete(resumed);
  f.studio.act(id, { action: 'retryJob', jobId: failed.id });
  const retried = f.studio.claim();
  const result = await complete(retried);
  approve('clip:1:1', 'clip:1:2', 'clip:1:3');
  await drain();
  const exported = head('export:1');
  assert.equal(f.studio.finish(retried, result), false);
  assert.deepEqual(head('export:1'), exported);

  act('retry', 'clip:1:2');
  const old = f.studio.claim();
  const late = await f.studio.perform(old);
  act('editPlan', 'plan:1:2', { camera: 'Low angle' });
  await drain();
  approve('frame:1:2');
  await drain();
  approve('clip:1:2');
  await drain();
  const updated = head('export:1');
  assert.notEqual(updated.id, exported.id);
  assert.equal(f.studio.finish(old, late), false);
  assert.ok(!state().evaluations.some(r => r.revisionIds.includes(late[0].id)));
  assert.deepEqual(head('export:1'), updated);
  assert.equal(updated.inputs[0], saved.id);
  assert.equal(updated.inputs[1], head('clip:1:2').id);
  assert.equal(updated.inputs[2], result[0].id);
});

test('a second idea supports script edits, explicit cuts, pinned previous clips and creator flags', async t => {
  const f = fixture(t);
  const idea = 'Mira sets off to find a library above the clouds.';
  const { id, act, approve, head, drain } = project(f, 1, idea);
  await drain();
  assert.equal(head('series').body.episodes[0].brief, idea);
  const first = head('frame:1:1');
  act('editScene', 'scene:1:2', { ...head('scene:1:2').body, action: 'Mira opens the door.' });
  await drain();
  assert.equal(head(first.slot).id, first.id);
  assert.equal(head('plan:1:3').body.action, 'Mira opens the door.');
  assert.throws(() => act('editPlan', 'plan:1:2', { start: 'At home' }), /previous ending/);
  act('editPlan', 'plan:1:2', { start: 'At home', cut: true });
  await drain();
  act('editPlan', 'plan:1:2', { start: head('plan:1:1').body.end, cut: false, carry: true });
  assert.equal(head('frame:1:2'), undefined);
  approve(first.slot);
  await drain();
  assert.equal(head('frame:1:2'), undefined);
  approve('clip:1:1');
  await drain();
  assert.ok(head('frame:1:2').inputs.includes(head('clip:1:1').id));
  f.studio.act(id, { action: 'flag', revision: first.id, reason: 'Wrong wardrobe' });
  assert.equal(head('clip:1:1'), undefined);
  assert.equal(head('frame:1:2'), undefined);
  assert.throws(() => approve(first.slot), /clean/);
});

test('rejects malformed writer history, caps retries, and scopes job and media lookups', async t => {
  const story = write(example, 2);
  story.episodes[0].prior.push(story.episodes[1].fact);
  assert.throws(() => planSeries(story, 2), /history/);
  const f = fixture(t);
  const one = project(f);
  await one.drain();
  const two = project(f);
  const retry = () => f.studio.act(two.id, { action: 'retryJob', jobId: two.jobId });
  for (let i = 0; i < 3; i++) {
    if (i) retry();
    f.studio.fail(f.studio.claim(), new Error('provider unavailable'));
  }
  assert.throws(retry, /exhausted/);
  const server = serverFor(f.studio);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api/projects`;
  const path = `/media/${one.head('frame:1:1').id}`;
  assert.equal((await fetch(`${url}/${two.id}${path}`)).status, 404);
  assert.equal((await fetch(`${url}/${two.id}/jobs/${one.jobId}`)).status, 404);
  const response = await fetch(`${url}/${one.id}${path}`, { headers: { Range: 'bytes=0-7' } });
  assert.equal(response.status, 206);
  assert.equal((await response.arrayBuffer()).byteLength, 8);
});
