const el = selector => document.querySelector(selector);
const app = el('#app');
const editor = el('#editor');
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const pad = n => String(n).padStart(2, '0');
const icons = {
  pen: 'M3 21l5-1L21 7l-4-4L4 16ZM14 6l4 4',
  film: 'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4',
  image: 'M3 4h18v16H3zM3 17l6-7 6 7 3-3 3 3M15 8h1',
  book: 'M5 3h11l3 3v15H5zM9 10h6M9 14h6M9 6h3',
  arrow: 'M3 12h18M14 5l7 7-7 7',
  check: 'M4 12l5 5L20 6',
  retry: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  play: 'M6 4l14 8-14 8Z',
  history: 'M4 11a8 8 0 1 1 2 7M4 5v6h6M12 8v5l3 1',
  evals: 'M9 5h12M9 12h12M9 19h12M2 5l2 2 3-4M2 12l2 2 3-4M2 19l2 2 3-4',
  spark: 'M10 4Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 4ZM19 2v6M16 5h6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
};
const icon = key => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
const tabs = [['Story & script', 'book'], ['References', 'image'], ['Storyboard', 'film'], ['Exports', 'play'], ['Evals', 'evals'], ['History', 'history']];
let studio, heads, byId, example, tab, ep, shot, preview, busy, timer, noticeTimer, generation = 0;
const media = r => `/api/projects/${studio.id}/media/${r.id}`;
const link = (rev, label) => `<a href="${media(rev)}" target="_blank" rel="noopener">${label}</a>`;
const episode = () => heads.series.body.episodes[ep - 1];
const status = (label, color = '') => `<span class="badge ${color}">${label}</span>`;
const revision = r => `${esc(r.slot)} v${r.version}`;
const pending = job => ['running', 'queued'].includes(job.status);
const work = slot => studio.jobs.find(j => j.slot === slot && (pending(j) || j.status === 'failed'));
const clean = r => r && !r.issue && !r.approved;
const ready = type => Object.values(heads).filter(r => r.slot.startsWith(`${type}:`) && clean(r));
const currentEval = slot => studio.evaluations.find(r => r.current && r.slot === slot);
const verdict = decision => status(decision, { pass: 'green', review: 'gold', block: 'red' }[decision]);
const score = report => `${Math.round(report.score * 100)}%`;
const btn = (action, label, id = '', cls = 'small') =>
  `<button type="button" class="${cls}" data-act="${action}" data-key="${id}">${label}</button>`;

function evalLink(slot) {
  const report = currentEval(slot);
  return report ? btn('tab', `Mock eval · ${score(report)} ${verdict(report.decision)}`, 4, 'plain') : '';
}

function notice(message) {
  const box = el('#notice');
  clearTimeout(noticeTimer);
  box.hidden = false;
  box.textContent = message;
  noticeTimer = setTimeout(() => { box.hidden = true; }, 6000);
}

async function api(path, data) {
  const response = await fetch(`/api/projects${path}`, data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : {});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function home() {
  app.innerHTML = `<div class="welcome">
    <form id="create">
      <div class="eyebrow">${icon('spark')} New project</div>
      <h1>Turn an idea into<br><em>a series.</em></h1>
      <div class="row"><label for="idea">Your story idea</label>
        <button type="button" data-act="example" class="plain">Use park example</button></div>
      <textarea id="idea" name="idea" maxlength="500" required rows="5" placeholder="Describe a character, a place and what happens next…">${esc(example)}</textarea>
      <div class="row controls"><div><label for="count">Episodes</label>
        <div class="step">${btn('minus', '−', '', 'plain')}<input id="count" type="number" min="1" max="6" value="3" required>${btn('plus', '+', '', 'plain')}</div></div>
        <button class="primary large">Create series ${icon('arrow')}</button></div>
    </form>
    <div class="cover">
      <div class="art"><div class="artbar"><b>SA &nbsp;/&nbsp; 001</b><span>● &nbsp; PREVIEW</span></div>
        <img src="/cover.svg" alt="Illustrated park with a bench and practice nets">
        <div class="artbar"><span>SHIVAJI PARK</span><span>16 : 9</span></div>
      </div>
      <p>Sample location &nbsp; / &nbsp; Synthetic artwork</p>
    </div>
  </div>
  <section class="steps">${[
    ['book', 'Write', 'Review connected briefs and edit scenes.'],
    ['image', 'Cast', 'Pin characters, places and props.'],
    ['film', 'Direct', 'Approve frames and repair single shots.'],
    ['play', 'Export', 'Play each episode in timeline order.'],
  ].map(([key, title, desc], index) => `<div><div class="stepicon">${icon(key)}</div><div><b>${pad(index + 1)} &nbsp; ${title}</b><p>${desc}</p></div></div>`).join('')}</section>`;
}

async function route() {
  const token = ++generation;
  clearTimeout(timer);
  editor.close();
  studio = null;
  tab = 2;
  ep = shot = 1;
  preview = 'auto';
  const id = location.hash.slice(1);
  el('#new').hidden = !id;
  try {
    const catalog = await api('');
    if (token !== generation) return;
    example = catalog.example;
    el('#projects').innerHTML = catalog.projects.length ? `<select aria-label="Open a project" id="switch">
      <option value="">Projects</option>${catalog.projects.map(p => `<option value="${p.id}" ${id === p.id ? 'selected' : ''}>${esc(p.idea.slice(0, 40))}</option>`).join('')}</select>` : '';
    if (!id) return home();
    app.innerHTML = '<p>Loading project…</p>';
    await refresh(id, token);
  } catch (error) {
    notice(error.message);
  }
}

async function refresh(id, token) {
  try {
    const result = await api(`/${id}`);
    if (token === generation && !busy) update(result);
  } catch (error) {
    if (token !== generation) return;
    notice(error.message);
    timer = setTimeout(() => refresh(id, token), 3000);
  }
}

function update(data) {
  clearTimeout(timer);
  if (data.jobs.some(pending)) timer = setTimeout(() => refresh(data.id, generation), 650);
  if (JSON.stringify(studio) === JSON.stringify(data)) return;
  studio = data;
  heads = Object.fromEntries(data.revisions.filter(r => r.current).map(r => [r.slot, r]));
  byId = Object.fromEntries(data.revisions.map(r => [r.id, r]));
  render();
}

async function submit(path, payload) {
  if (busy) return;
  const token = ++generation;
  busy = true;
  clearTimeout(timer);
  try {
    const result = await api(path, payload);
    if (token !== generation) return;
    editor.close();
    if (!path) location.hash = result.id;
    else {
      preview = 'auto';
      update(result);
    }
  } catch (error) {
    if (editor.open) el('#problem').textContent = error.message;
    else notice(error.message);
    if (studio) timer = setTimeout(() => refresh(studio.id, token), 500);
  } finally {
    busy = false;
  }
}

function episodeTabs() {
  return `<div class="episodes">${heads.series.body.episodes.map(e =>
    btn('episode', `Ep ${pad(e.n)}`, e.n, ep === e.n ? 'active' : '')).join('')}</div>`;
}

function script() {
  const e = episode();
  return `<div class="grid briefs">${heads.series.body.episodes.map(b =>
    `<button data-act="episode" data-key="${b.n}" class="panel brief ${b.n === ep ? 'chosen' : ''}">
      <span class="eyebrow">Episode ${pad(b.n)}</span><h3>${esc(b.title)}</h3><p>${esc(b.brief)}</p>
      <span class="fact"><b>Introduces</b> &nbsp;${esc(b.fact)}</span></button>`).join('')}</div>
    <div class="row section"><h2>${pad(ep)} &nbsp; ${esc(e.title)}</h2><span class="spacer"></span>
      ${evalLink(`story:${ep}`)}${btn('tab', `View storyboard ${icon('arrow')}`, 2)}</div>
    <p><b>At the start:</b> ${e.prior.length ? esc(e.prior.join(' ')) : 'No established facts yet.'}</p>
    ${[1, 2].map(n => {
      const scene = heads[`scene:${ep}:${n}`];
      const body = scene.body;
      return `<article class="panel scene"><div class="row"><div class="eyebrow">Scene ${pad(n)} &nbsp; / &nbsp; v${scene.version}</div>
        ${btn('editScene', `${icon('pen')} Edit scene`, scene.id)}</div>
        <h3>${esc(body.location)}</h3><p>${esc(body.action)}</p><blockquote>${esc(body.dialogue)}</blockquote></article>`;
    }).join('')}`;
}

function references() {
  return `<h2>Approved references</h2><p>Each frame uses exact versions. Approving a replacement keeps earlier work in History.</p>
    <div class="grid assets">${Object.values(heads).filter(r => r.slot.startsWith('asset:')).map(r => {
      const { name, description, type } = r.body;
      return `<article class="panel asset">
        <div class="sample ${type === 'Location' ? 'place' : ''}">${link(r, `<img src="${media(r)}" alt="${esc(name)}">`)}</div>
        <div class="row"><span class="eyebrow">${type}</span>${status(`Approved v${r.version}`, 'green')}</div>
        <h3>${esc(name)}</h3><p>${esc(description)}</p>
        ${work(r.slot) ? status(`Replacement ${work(r.slot).status}`) : btn('replaceAsset', 'Review replacement', r.id)}
      </article>`;
    }).join('')}</div>`;
}

function waiting(slot) {
  if (work(slot)) return work(slot).status;
  return studio.revisions.some(r => r.slot === slot) ? 'Rebuild needed' : 'Waiting';
}

function phase(frame, clip) {
  if (frame?.issue || clip?.issue) return status('Flagged', 'red');
  if (clip) return clip.approved ? status('Accepted', 'green') : status('Review clip', 'gold');
  if (clean(frame)) return status('Review frame', 'gold');
  return status(waiting(frame ? frame.slot.replace('frame', 'clip') : `frame:${ep}:${shot}`));
}

function storyboard() {
  const key = `${ep}:${shot}`;
  const plan = heads[`plan:${key}`];
  const p = plan.body;
  const frame = heads[`frame:${key}`], clip = heads[`clip:${key}`];
  const selected = clip && preview !== 'frame' ? clip : frame;
  const frames = ready('frame'), clips = ready('clip');
  return `<div class="row toolbox">${episodeTabs()}<span class="spacer"></span>
    ${frames.length ? btn('frames', `${icon('play')} Approve & render all (${frames.length})`, '', 'primary') : ''}
    ${clips.length ? btn('clips', `${icon('check')} Accept all clips (${clips.length})`, '', 'primary') : ''}
    ${studio.progress.exports === studio.count ? btn('tab', `View exports ${icon('arrow')}`, 3, 'primary') : ''}</div>
    <div class="workspace">
      <div class="panel viewer">
        <div class="row">
          <h3>${esc(episode().title)}</h3>
          <div class="episodes">${frame ? btn('preview', `Frame v${frame.version}`, 'frame', selected === frame ? 'active' : '') : ''}
            ${clip ? btn('preview', `Clip v${clip.version}`, 'clip', selected === clip ? 'active' : '') : ''}</div>
        </div>
        <div class="screen">${!frame ? `<span>${p.carry && !work(frameSlot(shot)) ? 'Accept the preceding clip first' : `Storyboard · ${waiting(frameSlot(shot))}`}</span>` :
          selected === clip ? `<video src="${media(clip)}" poster="${media(frame)}" controls playsinline preload="metadata"></video>` :
            link(frame, `<img src="${media(frame)}" alt="Synthetic shot ${shot}">`)}</div>
        <div class="row"><div class="eyebrow">Shot timeline</div><small>Synthetic • silent</small></div>
        <div class="timeline">${episode().order.map(number => {
          const f = heads[frameSlot(number)], c = heads[`clip:${ep}:${number}`];
          const plan = heads[`plan:${ep}:${number}`].body;
          return `<button class="thumb ${number === shot ? 'chosen' : ''}" data-act="shot" data-key="${number}">
            <div>${f ? `<img src="${media(f)}" alt="">` : ''}<span>${pad(number)}</span><small>${plan.duration}s</small></div>
            <b>${esc(plan.camera)}</b>${f ? phase(f, c) : status(waiting(frameSlot(number)))}</button>`;
        }).join('')}</div>
      </div>
      <aside class="panel detail">
        <div class="row"><div class="eyebrow">Scene ${pad(p.scene)} / Shot ${pad(shot)}</div>${btn('editPlan', `${icon('pen')} Edit`, plan.id, 'plain')}</div>
        <h2>${esc(p.camera)} <span class="muted">· ${p.duration}s</span></h2>
        <b>${esc(p.location)}</b><p>${esc(p.action)}</p>
        <div class="state"><small>${p.cut ? 'Cut' : 'Continuous'}${p.carry ? ' · Previous final frame inset' : ''}</small>
          <div>${esc(p.start)} ${icon('arrow')} ${esc(p.end)}</div></div>
        <div class="eyebrow">Reference pins</div>
        <div class="pins">${p.assets.map(a => {
          const ref = heads[`asset:${a}`];
          return btn('tab', `${esc(ref.body.name)} v${ref.version}`, 1, 'small');
        }).join('')}</div>
        <hr><div class="row"><b>${selected === clip && clip ? 'Clip' : 'Frame'} review</b>
          ${selected === frame && frame?.approved && !frame.issue ? status('Approved', 'green') : phase(frame, clip)}</div>
        ${selected?.issue ? `<p class="warning">${esc(selected.issue)}</p>` : ''}
        ${selected ? evalLink(selected.slot) : ''}
        <div class="actions">${clean(selected) ? btn('approve', selected === clip ? 'Accept clip' : 'Approve & render', selected.id, 'primary small') : ''}
          ${selected ? btn('retry', `${icon('retry')} Retry ${selected === clip ? 'clip' : 'frame'}`, selected.id) : ''}
          ${selected && !selected.issue ? btn('flag', 'Flag', selected.id) : ''}</div>
        ${clip || clean(frame) ? `<div class="simulate"><small>Test controls</small>
          ${clip ? btn('defect', 'Simulate shirt drift', clip.id, 'plain') : ''}
          ${btn('fail', 'Fail clip job', (clip ?? frame).id, 'plain')}</div>` : ''}
      </aside>
    </div>`;
}

const frameSlot = number => `frame:${ep}:${number}`;

function exportsView() {
  return `<h2>Episode exports</h2><p>Local synthetic MP4s · Silent storyboard cards in accepted shot order.</p>
    <div class="grid exports">${heads.series.body.episodes.map(e => {
      const r = heads[`export:${e.n}`];
      return `<article class="panel"><div class="eyebrow">Episode ${pad(e.n)} ${r ? ` / v${r.version}` : ''}</div>
        <h3>${esc(e.title)}</h3>${r ? `<video src="${media(r)}" poster="${media(byId[byId[r.inputs[0]].inputs[0]])}" controls playsinline preload="metadata"></video>
        <div class="pins">${r.inputs.map(id => link(byId[id], revision(byId[id]))).join(' → ')}</div>
        <a href="${media(r)}" class="button primary" download="synthetic-episode-${e.n}-v${r.version}.mp4">${icon('download')} Download MP4</a>` :
        `<div class="empty">${waiting(`export:${e.n}`)} · Accept all three clips</div>${btn('board', 'Review episode', e.n)}`}</article>`;
    }).join('')}</div>`;
}

function checks(report) {
  return report.checks.map(c => `<div class="eval-check">
    <div class="row"><b>${esc(c.rule)}</b>${verdict(c.outcome)}</div>
    <p>${esc(c.evidence)}</p></div>`).join('');
}

function visualResult(rev) {
  const report = currentEval(rev.slot);
  const label = `${rev.slot.startsWith('clip:') ? 'Clip' : 'Frame'} v${rev.version}`;
  if (!report) return `<p>${label} · Created before evals. Retry to evaluate.</p>`;
  return `<div class="row sample-result">${link(rev, label)}<span>${score(report)} ${verdict(report.decision)}</span></div>`;
}

function colours(report) {
  const swatch = color => `<span class="swatch" style="background:${esc(color)}"></span>${esc(color)}`;
  return `<div class="swatches"><small>Expected ${swatch(report.expected)}</small><small>Observed ${swatch(report.observed)}</small></div>`;
}

function evals() {
  const story = currentEval(`story:${ep}`);
  const archived = studio.evaluations.filter(r => !r.current && Number(r.slot.split(':')[1]) === ep).reverse();
  const next = heads.series.body.episodes[ep];
  const first = heads[`scene:${ep}:1`];
  return `<div class="row"><h2>Mock evals</h2>${episodeTabs()}</div>
    <p>Local rules, not an AI judge. Reports update when a scene changes or a new frame or clip is generated.</p>
    <div class="eval-grid">
      <section class="panel">
        <div class="row"><h3>Story quality</h3>${verdict(story.decision)}</div>
        <div class="row"><strong class="eval-score">${score(story)}</strong>
          <small>${story.checks.filter(c => c.outcome === 'pass').length} of ${story.checks.length} checks passed</small></div>
        <progress aria-label="Story quality" value="${story.score}" max="1"></progress>
        <p><b>Brief:</b> ${esc(episode().brief)}</p>
        <p>Review suggestions are advisory. The creator decides what to revise.</p>
        ${checks(story)}
        <div class="actions">${btn('tab', 'Review script', 0)}
          ${next ? btn('reveal', 'Try early reveal', first.id, 'plain') : ''}</div>
        <small>${story.rubricVersion} · ${story.revisionIds.slice(1).map(id => revision(byId[id])).join(' + ')}</small>
      </section>
      <section class="panel">
        <h3>Visual continuity</h3>
        <p>We compare the shirt to its reference, then every video frame to the approved image. Small compression shifts are OK. A mismatch blocks acceptance.</p>
        ${episode().order.map(n => {
          const frame = heads[frameSlot(n)], clip = heads[`clip:${ep}:${n}`];
          const report = currentEval((clip ?? frame)?.slot);
          return `<article class="eval-check">
            <div class="row"><b>Shot ${pad(n)}</b>${btn('shot', `Open shot ${icon('arrow')}`, n, 'plain')}</div>
            ${frame ? visualResult(frame) : `<small>Frame: ${waiting(frameSlot(n))}</small>`}
            ${clip ? visualResult(clip) : '<small>No clip to evaluate yet.</small>'}
            ${report ? `<p class="${report.decision === 'block' ? 'warning' : ''}">${esc(report.checks[0].evidence)}</p>
              ${colours(report)}` : ''}
          </article>`;
        }).join('')}
      </section>
    </div>
    ${archived.length ? `<details class="panel records"><summary>Previous reports for episode ${pad(ep)} (${archived.length})</summary>
      ${archived.map(r => `<details class="eval-check"><summary>${r.slot.startsWith('story:') ? 'Story quality' : revision(byId[r.revisionIds[0]])} · ${score(r)} ${verdict(r.decision)}</summary>
        <small>${esc(r.rubricVersion)} · ${r.revisionIds.map(id => revision(byId[id])).join(' + ')}</small>
        ${checks(r)}${r.expected ? colours(r) : ''}</details>`).join('')}
    </details>` : ''}`;
}

function history() {
  const { storyboardMs, exportMs, defects } = studio.progress;
  return `<h2>Revision history</h2><p>First frame: ${(storyboardMs / 1000).toFixed(1)}s &nbsp; / &nbsp; All exports: ${exportMs ? (exportMs / 1000).toFixed(1) + 's' : 'Pending'}
    &nbsp; / &nbsp; Defects: ${defects} &nbsp; / &nbsp; Mock cost: $0</p>
    <details class="panel"><summary>Job log (${studio.jobs.length})</summary>
      ${studio.jobs.toReversed().map(j => `<p>${status(j.status)} ${j.slot} · attempt ${j.attempts} · ${j.id} ${esc(j.error || '')}</p>`).join('')}</details>
    <div class="panel records">${studio.revisions.toReversed().map(r => {
      const hasFile = /^(asset|frame|clip|export):/.test(r.slot);
      return `<div class="record"><div>${hasFile ? link(r, revision(r)) : `<b>${revision(r)}</b>`}
        ${r.current ? status('Current', 'green') : status('Archived')}
        ${r.approved ? status('Approved') : ''}${r.issue ? `<p class="warning">${esc(r.issue)}</p>` : ''}</div>
        <div><small>${r.inputs.map(id => revision(byId[id])).join(' + ') || 'Source'}</small>
        <details><summary>Details</summary><pre>${esc(JSON.stringify(r.body, null, 2))}</pre></details></div></div>`;
    }).join('')}</div>`;
}

function render() {
  const oldVideo = app.querySelector('video');
  const progress = studio.progress;
  const failures = studio.jobs.filter(j => j.status === 'failed');
  const active = studio.jobs.filter(pending);
  app.innerHTML = `<div class="row heading"><div><div class="eyebrow">Series studio ${active.length ? ` · ${active.length} job${active.length === 1 ? '' : 's'} active` : ''}</div>
    <h2>${esc(heads.series?.body.title ?? 'Writing your series…')}</h2></div>
    <div class="progress">${progress.frames}/${progress.total} frames &nbsp; · &nbsp; ${progress.clips}/${progress.total} clips &nbsp; · &nbsp; ${progress.exports}/${studio.count} exports
      <progress max="${progress.total * 3 + studio.count}" value="${progress.frames + progress.clips + progress.accepted + progress.exports}"></progress></div></div>
    ${failures.map(j => `<div class="row warning"><span><b>${j.slot} failed</b> · ${esc(j.error)}</span>
      ${j.canRetry ? btn('retryJob', 'Retry job', j.id) : 'Retry limit reached'}</div>`).join('')}
    ${heads.series ? `<nav>${tabs.map(([label, key], index) => btn('tab', `${icon(key)} ${label}`, index, tab === index ? 'selected' : '')).join('')}</nav>
      ${[script, references, storyboard, exportsView, evals, history][tab]()}` :
      `<div class="empty">${failures.length ? 'Review the failed job above.' : 'Planning scenes and preparing references…'}<p>${esc(studio.idea)}</p>Job ${studio.jobs[0].id}</div>`}`;
  if (oldVideo && !oldVideo.paused) app.querySelector(`video[src="${oldVideo.getAttribute('src')}"]`)?.replaceWith(oldVideo);
}

function edit(action, rev) {
  const b = rev.body;
  const field = (key, label, max = 80) => `<label>${label}${max > 80 ?
    `<textarea name="${key}" maxlength="${max}" rows="3" required>${esc(b[key] ?? '')}</textarea>` :
    `<input name="${key}" maxlength="${max}" value="${esc(b[key])}" required>`}</label>`;
  const titles = { editScene: 'Edit scene', editPlan: 'Edit shot', replaceAsset: 'Replace reference', flag: 'Flag continuity' };
  let fields;
  if (action === 'editScene') {
    const previous = studio.revisions.find(r => r.slot === rev.slot && r.version === rev.version - 1);
    fields = field('location', 'Location') + field('action', 'Action', 600) + field('dialogue', 'Dialogue', 500) +
      (previous ? btn('restoreLine', 'Use previous dialogue', previous.id, 'plain') : '') +
      '<p>Saving replans this scene’s frames and retires dependent clips and exports. Series facts stay fixed.</p>';
  } else if (action === 'editPlan') {
    fields = field('camera', 'Camera') + field('action', 'Action', 600) + field('start', 'Starting state') +
      field('end', 'Ending state') + `<label>Seconds<input type="number" name="duration" min="1" max="10" value="${b.duration}" required></label>
        ${b.number === 2 ? `<label><input type="checkbox" name="cut" ${b.cut ? 'checked' : ''}> Deliberate cut / time jump</label>
          <label><input type="checkbox" name="carry" ${b.carry ? 'checked' : ''}> Include preceding clip’s final frame as an inset</label>` : ''}
        <p>Saving generates a new frame. Existing renders remain in History.</p>`;
  } else if (action === 'replaceAsset') {
    const slots = studio.impact[rev.id];
    fields = `<div class="row"><b>${esc(b.name)} v${rev.version}</b><label>New color <input type="color" name="color" value="${b.color}"></label></div>
      ${field('description', 'Reference notes', 500)}
      <p>Color changes the synthetic image. Notes are for the creator.</p>
      <b>Dependent work (${slots.length})</b><p>${slots.map(slot => heads[slot] ? revision(heads[slot]) : slot + ' (pending)').join(' · ') || 'None'}</p>
      <p>These frames will regenerate. Review and accept new renders to rebuild the affected exports.</p>`;
  } else fields = field('reason', 'Observed defect', 200) + '<p>Flagging retires dependent work until this revision is replaced.</p>';
  editor.innerHTML = `<form id="change" data-action="${action}" data-revision="${rev.id}">
    <div class="row"><h2>${titles[action]}</h2>${btn('close', 'Close', '', 'plain')}</div>
    ${fields}<div id="problem" role="alert"></div>
    <button class="primary">${action === 'replaceAsset' ? 'Approve replacement' : action === 'flag' ? 'Flag revision' : 'Save revision'}</button></form>`;
  editor.showModal();
}

document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'create') return submit('', { idea: el('#idea').value, count: +el('#count').value });
  const { action, revision } = form.dataset;
  const changes = Object.fromEntries(new FormData(form));
  if (action === 'editPlan') {
    changes.duration = +changes.duration;
    if (form.elements.cut) {
      changes.cut = form.elements.cut.checked;
      changes.carry = form.elements.carry.checked;
    }
  }
  submit(`/${studio.id}/actions`, { action, revision, changes, reason: changes.reason });
});

document.addEventListener('click', event => {
  const button = event.target.closest('[data-act]');
  if (!button || busy) return;
  const { act, key } = button.dataset;
  if (act === 'example') return el('#idea').value = example;
  if (act === 'minus') return el('#count').stepDown();
  if (act === 'plus') return el('#count').stepUp();
  if (act === 'close') return editor.close();
  if (act === 'restoreLine') return editor.querySelector('[name=dialogue]').value = byId[key].body.dialogue;
  if (act === 'reveal') {
    edit('editScene', byId[key]);
    const line = editor.querySelector('[name=dialogue]');
    line.value = `Narrator: ${heads.series.body.episodes[ep].fact}`;
    line.focus();
    line.select();
    return;
  }
  if (['editScene', 'editPlan', 'replaceAsset', 'flag'].includes(act)) return edit(act, byId[key]);
  if (act === 'tab') tab = +key;
  else if (act === 'episode' || act === 'board') {
    ep = +key;
    shot = 1;
    if (act === 'board') tab = 2;
  } else if (act === 'shot') {
    shot = +key;
    tab = 2;
  } else if (act !== 'preview') {
    const request = { action: act, revision: key };
    if (['frames', 'clips', 'approve'].includes(act)) {
      request.action = 'approve';
      request.ids = act === 'approve' ? [key] : ready(act.slice(0, -1)).map(r => r.id);
    }
    if (act === 'retryJob') request.jobId = key;
    return submit(`/${studio.id}/actions`, request);
  }
  preview = act === 'preview' ? key : 'auto';
  render();
});

el('#projects').addEventListener('change', event => { location.hash = event.target.value; });
window.addEventListener('hashchange', route);
route();
