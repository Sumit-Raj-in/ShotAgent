import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { constraints, planSeries, requireInput, sceneFields, shotAction, text, validateShots, write } from './story.js';
import { mediaStore } from './media.js';
import { evaluateStory } from './evals.js';

const maxAttempts = 3;
const kind = slot => slot.split(':')[0];
const parse = row => ({ ...row, body: JSON.parse(row.body), inputs: JSON.parse(row.inputs) });
const item = (slot, body, inputs = [], approved = true, issue = null) =>
  ({ id: randomUUID(), slot, body, inputs, approved, issue });

// Inputs always point backwards in creation order. Walk only the selected branch.
function downstream(revisions, root) {
  const affected = new Set([root]);
  for (const rev of revisions) {
    if (rev.current && rev.inputs.some(id => affected.has(id))) affected.add(rev.id);
  }
  return affected;
}

export class Studio {
  constructor(directory) {
    this.root = join(directory, 'media');
    mkdirSync(this.root, { recursive: true });
    this.media = mediaStore(this.root);
    this.db = new DatabaseSync(join(directory, 'studio.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY, idea TEXT NOT NULL, count INTEGER NOT NULL, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS revisions (
        id TEXT PRIMARY KEY, project TEXT REFERENCES projects, slot TEXT NOT NULL, version INTEGER NOT NULL,
        body TEXT NOT NULL, inputs TEXT NOT NULL, approved INTEGER, issue TEXT, created INTEGER NOT NULL,
        current INTEGER NOT NULL DEFAULT 1, UNIQUE(project,slot,version)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS head ON revisions(project,slot) WHERE current=1;
      CREATE TABLE IF NOT EXISTS evaluations (
        project TEXT REFERENCES projects, slot TEXT NOT NULL, revisionIds TEXT NOT NULL,
        report TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(project,slot,revisionIds)
      );
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, project TEXT REFERENCES projects, slot TEXT NOT NULL, inputs TEXT NOT NULL,
        status TEXT NOT NULL, attempts INTEGER DEFAULT 0, lease TEXT, error TEXT, fault TEXT, payload TEXT,
        ended INTEGER
      );
      CREATE UNIQUE INDEX IF NOT EXISTS active ON jobs(project,slot)
        WHERE status IN ('queued','running','failed');
      UPDATE jobs SET lease=NULL, status=CASE WHEN attempts < ${maxAttempts} THEN 'queued' ELSE 'failed' END,
        error='Worker interrupted' WHERE status='running';
    `);
    const unscored = this.db.prepare(`SELECT project FROM revisions r WHERE slot='series' AND current=1
      AND NOT EXISTS (SELECT 1 FROM evaluations e WHERE e.project=r.project AND e.slot='story:1')`).all();
    for (const { project } of unscored) this.transaction(() => this.evaluateScripts(project));
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  create({ idea, count = 3 }) {
    const validated = constraints(idea, count);
    const id = randomUUID();
    mkdirSync(join(this.root, id));
    return this.transaction(() => {
      this.db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run(id, validated.idea, count, Date.now());
      return { id, jobId: this.enqueue(id, 'series', []) };
    });
  }

  projects() {
    return this.db.prepare('SELECT * FROM projects ORDER BY rowid DESC').all();
  }

  project(id) {
    const row = this.db.prepare('SELECT * FROM projects WHERE id=?').get(id);
    requireInput(row, 'Project not found.');
    return row;
  }

  revisions(id, current = false) {
    return this.db.prepare(`SELECT * FROM revisions WHERE project=? ${current ? 'AND current=1' : ''} ORDER BY rowid`).all(id).map(parse);
  }

  jobs(id) {
    return this.db.prepare('SELECT id,slot,status,inputs,error,attempts,ended FROM jobs WHERE project=? ORDER BY rowid').all(id)
      .map(j => ({ ...j, inputs: JSON.parse(j.inputs), stage: kind(j.slot), canRetry: j.status === 'failed' && j.attempts < maxAttempts }));
  }

  snapshot(id) {
    const project = this.project(id);
    const revisions = this.revisions(id);
    const selected = revisions.filter(r => r.current);
    const currentIds = new Set(selected.map(r => r.id));
    const evaluations = this.db.prepare('SELECT * FROM evaluations WHERE project=? ORDER BY rowid').all(id)
      .map(row => {
        const revisionIds = JSON.parse(row.revisionIds);
        return { slot: row.slot, revisionIds, created: row.created,
          current: revisionIds.every(key => currentIds.has(key)), ...JSON.parse(row.report) };
      });
    const jobs = this.jobs(id);
    const ofKind = name => selected.filter(r => kind(r.slot) === name);
    const impact = {};
    for (const asset of ofKind('asset')) {
      const affected = downstream(selected, asset.id);
      impact[asset.id] = selected.filter(r => r.id !== asset.id && affected.has(r.id)).map(r => r.slot);
      for (const job of jobs) {
        if (['queued', 'running'].includes(job.status) && job.stage !== 'asset' && job.inputs.some(input => affected.has(input))) {
          impact[asset.id].push(job.slot);
        }
      }
    }
    const first = revisions.find(r => kind(r.slot) === 'frame');
    const final = ofKind('export');
    const total = ofKind('plan').length || project.count * 3;
    return { ...project, revisions, jobs, impact, evaluations, progress: {
      total, frames: ofKind('frame').length, clips: ofKind('clip').length,
      accepted: ofKind('clip').filter(r => r.approved && !r.issue).length, exports: final.length,
      storyboardMs: first ? first.created - project.created : null,
      exportMs: final.length === project.count ? Math.max(...final.map(r => r.created)) - project.created : null,
      defects: revisions.filter(r => r.issue).length,
    } };
  }

  file(project, revision) {
    const row = this.db.prepare('SELECT slot FROM revisions WHERE project=? AND id=?').get(project, revision);
    if (!row || !['asset', 'frame', 'clip', 'export'].includes(kind(row.slot))) return null;
    return this.media.path(project, revision, kind(row.slot));
  }

  recordEvaluation(project, slot, revisionIds, report) {
    this.db.prepare('INSERT INTO evaluations(project,slot,revisionIds,report,created) VALUES(?,?,?,?,?)')
      .run(project, slot, JSON.stringify(revisionIds), JSON.stringify(report), Date.now());
  }

  evaluateScripts(project, changedEpisode) {
    const heads = new Map(this.revisions(project, true).map(r => [r.slot, r]));
    const series = heads.get('series');
    for (const { n } of series.body.episodes) {
      if (changedEpisode !== undefined && n !== changedEpisode) continue;
      const scenes = [1, 2].map(i => heads.get(`scene:${n}:${i}`));
      const report = evaluateStory(series.body.episodes, n, scenes.map(scene => scene.body));
      this.recordEvaluation(project, `story:${n}`, [series.id, ...scenes.map(scene => scene.id)], report);
    }
  }

  insert(project, rev) {
    const now = Date.now();
    this.db.prepare(`INSERT INTO revisions(id,project,slot,version,body,inputs,approved,issue,created)
      SELECT ?,?,?,coalesce(max(version),0)+1,?,?,?,?,? FROM revisions WHERE project=? AND slot=?`)
      .run(rev.id, project, rev.slot, JSON.stringify(rev.body), JSON.stringify(rev.inputs),
        rev.approved ? now : null, rev.issue, now, project, rev.slot);
    if (rev.evaluation) this.recordEvaluation(project, rev.slot, [rev.id, ...rev.inputs], rev.evaluation);
  }

  invalidate(project, root, keepRoot = false) {
    const affected = downstream(this.revisions(project, true), root);
    for (const id of affected) {
      if (!keepRoot || id !== root) this.db.prepare('UPDATE revisions SET current=0 WHERE id=?').run(id);
    }
    for (const job of this.jobs(project)) {
      if (job.status !== 'done' && job.inputs.some(input => affected.has(input))) {
        this.db.prepare("UPDATE jobs SET status='superseded',lease=NULL WHERE id=?").run(job.id);
      }
    }
  }

  enqueue(project, slot, inputs, fault = null, payload = null) {
    const id = randomUUID();
    this.db.prepare(`INSERT INTO jobs(id,project,slot,inputs,status,fault,payload) VALUES(?,?,?,?,'queued',?,?)`)
      .run(id, project, slot, JSON.stringify(inputs), fault, JSON.stringify(payload));
    return id;
  }

  schedule(project) {
    const heads = new Map(this.revisions(project, true).map(r => [r.slot, r]));
    if (!heads.has('series')) return;
    const occupied = new Set(this.jobs(project).filter(j => ['queued', 'running', 'failed'].includes(j.status)).map(j => j.slot));
    const ready = r => r?.approved && !r.issue;
    const missing = slot => !heads.has(slot) && !occupied.has(slot);
    for (const episode of heads.get('series').body.episodes) {
      const timeline = [];
      for (const number of episode.order) {
        const key = `${episode.n}:${number}`;
        const plan = heads.get(`plan:${key}`);
        const frame = heads.get(`frame:${key}`);
        const clip = heads.get(`clip:${key}`);
        if (missing(`frame:${key}`)) {
          const inputs = [plan, ...plan.body.assets.map(a => heads.get(`asset:${a}`))];
          if (plan.body.carry) inputs.push(heads.get(`clip:${episode.n}:${number - 1}`));
          if (inputs.every(ready)) this.enqueue(project, `frame:${key}`, inputs.map(r => r.id));
        }
        if (ready(frame) && missing(`clip:${key}`)) this.enqueue(project, `clip:${key}`, [frame.id]);
        if (ready(clip)) timeline.push(clip.id);
      }
      if (timeline.length === episode.order.length && missing(`export:${episode.n}`)) {
        this.enqueue(project, `export:${episode.n}`, timeline);
      }
    }
  }

  act(project, request) {
    return this.transaction(() => {
      this.project(project);
      const heads = this.revisions(project, true);
      const current = id => {
        const rev = heads.find(r => r.id === id);
        requireInput(rev, 'This revision is no longer current. Refresh before editing.');
        return rev;
      };
      const { action, revision, changes } = request;
      if (action === 'approve') {
        requireInput(Array.isArray(request.ids) && request.ids.length, 'Select revisions to approve.');
        for (const id of request.ids) {
          const rev = current(id);
          requireInput(['frame', 'clip'].includes(kind(rev.slot)) && !rev.issue, 'Only clean frames and clips can be approved.');
          this.db.prepare('UPDATE revisions SET approved=coalesce(approved,?) WHERE id=?').run(Date.now(), id);
        }
      } else if (action === 'retryJob') {
        const job = this.jobs(project).find(j => j.id === request.jobId);
        requireInput(job?.canRetry, 'Job is not retryable or has exhausted its three attempts.');
        this.db.prepare("UPDATE jobs SET status='queued',error=NULL,fault=NULL,ended=NULL WHERE id=?").run(job.id);
      } else {
        const rev = current(revision);
        const [stage, ep, shot] = rev.slot.split(':');
        const shotMedia = ['clip', 'frame'].includes(stage);
        if (action === 'replaceAsset' && stage === 'asset') {
          requireInput(typeof changes?.color === 'string' && /^#[0-9a-f]{6}$/i.test(changes.color), 'Choose a valid color.');
          requireInput(!this.jobs(project).some(j => j.slot === rev.slot && ['running', 'queued', 'failed'].includes(j.status)),
            'A replacement is already pending.');
          this.enqueue(project, rev.slot, [revision], null, { ...rev.body,
            color: changes.color, description: text(changes.description, 'Description') });
        } else if (action === 'editScene' && stage === 'scene' && changes) {
          const scene = item(rev.slot, sceneFields(changes), rev.inputs);
          const plans = heads.filter(r => r.inputs.includes(revision) && kind(r.slot) === 'plan');
          this.invalidate(project, revision);
          this.insert(project, scene);
          this.evaluateScripts(project, Number(ep));
          for (const plan of plans) {
            const body = { ...plan.body, location: scene.body.location };
            if (scene.body.action !== rev.body.action || body.action === shotAction(rev.body, body.number)) {
              body.action = shotAction(scene.body, body.number);
            }
            this.insert(project, item(plan.slot, body, [scene.id]));
          }
        } else if (action === 'editPlan' && stage === 'plan' && changes) {
          const next = { ...rev.body };
          for (const field of ['camera', 'duration', 'action', 'start', 'end', 'cut', 'carry']) {
            if (Object.hasOwn(changes, field)) next[field] = changes[field];
          }
          const shots = heads.filter(r => r.slot.startsWith(`plan:${ep}:`)).map(r => r.id === revision ? next : r.body)
            .sort((a, b) => a.number - b.number);
          const catalog = Object.fromEntries(heads.filter(r => kind(r.slot) === 'asset').map(r => [r.slot.slice(6), r]));
          validateShots(shots, catalog);
          this.invalidate(project, revision);
          this.insert(project, item(rev.slot, next, rev.inputs));
        } else if (action === 'flag' && shotMedia) {
          requireInput(!rev.issue, 'This revision has already been flagged.');
          this.invalidate(project, revision, true);
          this.db.prepare('UPDATE revisions SET issue=? WHERE id=?').run(text(request.reason, 'Reason', 200), revision);
        } else if (action === 'retry' && shotMedia) {
          this.invalidate(project, revision);
        } else if ((action === 'defect' || action === 'fail') && stage === 'clip') {
          this.invalidate(project, revision);
          this.enqueue(project, rev.slot, rev.inputs, action);
        } else if (action === 'fail' && stage === 'frame' && !rev.approved && !rev.issue) {
          this.db.prepare('UPDATE revisions SET approved=? WHERE id=?').run(Date.now(), revision);
          this.enqueue(project, `clip:${ep}:${shot}`, [revision], 'fail');
        } else {
          requireInput(false, 'Invalid action for this revision.');
        }
      }
      this.schedule(project);
    });
  }

  // A fresh lease fences completions from earlier attempts, including after restart.
  claim(executing = this.db.prepare("SELECT project FROM jobs WHERE status='running'").all().map(j => j.project)) {
    const job = this.db.prepare(`SELECT * FROM jobs WHERE status='queued' AND project NOT IN
      (SELECT value FROM json_each(?) GROUP BY value HAVING count(*) >= 2)
      ORDER BY rowid LIMIT 1`).get(JSON.stringify(executing));
    if (!job) return null;
    job.lease = randomUUID();
    this.db.prepare("UPDATE jobs SET status='running',attempts=attempts+1,lease=?,error=NULL WHERE id=?").run(job.lease, job.id);
    return { ...job, inputs: JSON.parse(job.inputs), payload: JSON.parse(job.payload) };
  }

  async perform(job) {
    const { project, slot, inputs, fault } = job;
    const [stage, key] = slot.split(':');
    const { idea, count } = this.project(project);
    const resolve = id => parse(this.db.prepare('SELECT * FROM revisions WHERE id=? AND project=?').get(id, project));
    const file = rev => this.media.path(project, rev.id, kind(rev.slot));
    if (stage === 'series') {
      const story = write(idea, count);
      const plans = planSeries(story, count);
      const series = item('series', { title: story.title, park: story.park, episodes: story.episodes.map(({ scenes, ...brief }, i) =>
        ({ ...brief, order: plans[i].map(p => p.number) })) });
      const bundle = [series];
      for (const [name, body] of Object.entries(story.assets)) {
        const ref = item(`asset:${name}`, body);
        await writeFile(file(ref), await this.media.asset(name, body.color, story.park));
        bundle.push(ref);
      }
      for (const [i, episode] of story.episodes.entries()) {
        const scenes = episode.scenes.map((scene, n) => item(`scene:${episode.n}:${n + 1}`, scene, [series.id]));
        bundle.push(...scenes, ...plans[i].map(plan => item(`plan:${episode.n}:${plan.number}`, plan, [scenes[plan.scene - 1].id])));
      }
      return bundle;
    }
    if (stage === 'asset') {
      const ref = item(slot, job.payload);
      const series = this.revisions(project, true).find(r => r.slot === 'series');
      await writeFile(file(ref), await this.media.asset(key, ref.body.color, series.body.park));
      return [ref];
    }
    if (stage === 'frame') {
      const [plan, ...refs] = inputs.map(resolve);
      const carry = plan.body.carry ? refs.pop() : null;
      const frame = item(slot, { plan: plan.id }, inputs, false);
      await writeFile(file(frame), await this.media.frame(project, key, plan.body, refs, carry));
      const lead = refs.find(ref => ref.slot === 'asset:lead');
      return this.checkMedia(frame, file(frame), this.media.evaluateFrame(file(frame), plan.body.number, lead.body.color));
    }
    if (stage === 'clip') {
      if (fault === 'fail') throw new Error('Simulated video provider failure. Retry this job.');
      const plan = resolve(resolve(inputs[0]).body.plan).body;
      const clip = item(slot, { duration: plan.duration }, inputs, false);
      await this.media.clip(project, inputs[0], plan, fault === 'defect', file(clip));
      return this.checkMedia(clip, file(clip), this.media.evaluateClip(file(clip), project, inputs[0], plan));
    }
    const output = item(slot, { timeline: inputs }, inputs);
    await this.media.assemble(inputs, file(output));
    return [output];
  }

  async checkMedia(rev, file, evaluation) {
    try {
      rev.evaluation = await evaluation;
    } catch (error) {
      await rm(file, { force: true });
      throw new Error(`Visual eval failed: ${error.message}`, { cause: error });
    }
    if (rev.evaluation.decision === 'block') rev.issue = rev.evaluation.checks[0].evidence;
    return [rev];
  }

  finish(job, result) {
    return this.transaction(() => {
      const { project, inputs } = job;
      const claimed = this.db.prepare(`UPDATE jobs SET status='done',ended=?,lease=NULL
        WHERE id=? AND project=? AND lease=? AND status='running'`).run(Date.now(), job.id, project, job.lease);
      if (!claimed.changes) return false;
      const selected = this.revisions(project, true);
      if (!inputs.every(id => selected.some(r => r.id === id && r.approved && !r.issue))) {
        this.db.prepare("UPDATE jobs SET status='superseded' WHERE id=?").run(job.id);
        return false;
      }
      if (kind(job.slot) === 'asset') this.invalidate(project, inputs[0]);
      for (const rev of result) this.insert(project, rev);
      if (job.slot === 'series') this.evaluateScripts(project);
      this.schedule(project);
      return true;
    });
  }

  fail(job, error) {
    this.db.prepare(`UPDATE jobs SET status='failed',error=?,ended=?,lease=NULL
      WHERE id=? AND lease=? AND status='running'`).run(error.message.slice(0, 500), Date.now(), job.id, job.lease);
  }

  async process(job) {
    try {
      const result = await this.perform(job);
      if (!this.finish(job, result)) {
        for (const rev of result) {
          if (!this.file(job.project, rev.id) && ['asset', 'frame', 'clip', 'export'].includes(kind(rev.slot))) {
            await rm(this.media.path(job.project, rev.id, kind(rev.slot)), { force: true });
          }
        }
      }
    } catch (error) {
      this.fail(job, error);
      console.error(`Job ${job.id} (${job.slot}):`, error.message);
    }
  }

  startWorker() {
    // Superseded encodes still occupy physical capacity until their processes exit.
    const running = new Map();
    const tick = () => {
      while (running.size < 4) {
        const job = this.claim([...running.values()]);
        if (!job) break;
        const task = this.process(job).finally(() => running.delete(task));
        running.set(task, job.project);
      }
    };
    const timer = setInterval(tick, 100);
    return async () => {
      clearInterval(timer);
      await Promise.all(running.keys());
    };
  }
}
