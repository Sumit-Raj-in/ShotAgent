const words = value => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const normalize = value => words(value).join(' ');
const common = new Set(['a', 'an', 'the', 'to', 'in', 'on', 'at', 'and', 'for', 'it', 'of', 'with', 'is']);

export function evaluateStory(episodes, number, scenes) {
  const episode = episodes[number - 1];
  const script = normalize(scenes.map(s => `${s.location} ${s.action} ${s.dialogue}`).join(' '));
  const vocabulary = new Set(script.split(' '));
  const terms = [...new Set(words(episode.brief).filter(word => !common.has(word)))];
  const shared = terms.filter(word => vocabulary.has(word));
  const actions = scenes.map(s => normalize(s.action));
  const lines = scenes.map(s => normalize(s.dialogue.split(':').slice(1).join(':')));
  const reveal = episodes.slice(number).find(e => ` ${script} `.includes(` ${normalize(e.fact)} `));
  const checks = [];
  function check(rule, pass, evidence) {
    checks.push({ rule, outcome: pass ? 'pass' : 'review', evidence });
  }

  if (terms.length) {
    const required = Math.min(2, terms.length);
    check('Brief overlap', shared.length >= required,
      `Shared words: ${shared.join(', ') || 'none'}. Minimum: ${required}.`);
  }
  const distinct = new Set(actions).size === actions.length && actions.every(action => words(action).length >= 4);
  check('Scene progression', distinct, distinct ? 'Each scene has a distinct action of at least four words.'
    : 'Give each scene a different action of at least four words.');
  const dialogue = scenes.every(s => /^[^:]+:\s*\S/.test(s.dialogue)) && lines.every(Boolean) && new Set(lines).size === lines.length;
  check('Dialogue', dialogue, dialogue ? 'Each scene has a speaker and a distinct line.'
    : 'Use “Speaker: dialogue” and avoid repeating the same line.');
  if (number < episodes.length) {
    check('Fact timing', !reveal, reveal ? `Early reveal from episode ${reveal.n}: “${reveal.fact}”`
      : 'No later episode fact appears verbatim in this script.');
  }
  const passed = checks.filter(c => c.outcome === 'pass').length;
  return { rubricVersion: 'story-v1', decision: passed === checks.length ? 'pass' : 'review',
    score: passed / checks.length, checks };
}

const hex = rgb => `#${Buffer.from(rgb).toString('hex')}`;

export function evaluateShirt(expected, samples, fps) {
  if (!samples.length) throw new Error('Cannot evaluate an empty shirt sample.');
  // Lossy H.264 encoding can shift a channel by a few levels even on a still image.
  const matches = samples.map(rgb => rgb.every((v, i) => Math.abs(v - expected[i]) <= 32));
  const first = matches.indexOf(false);
  const passed = matches.filter(Boolean).length;
  const decision = first < 0 ? 'pass' : 'block';
  const evidence = `${passed}/${samples.length} shirt samples match.`;
  const check = { rule: 'Shirt colour', outcome: decision, evidence };
  if (first >= 0) {
    check.atMs = Math.round(1000 * first / fps);
    check.evidence += ` First mismatch at ${(check.atMs / 1000).toFixed(2)} s.`;
  }
  return { rubricVersion: 'shirt-v1', decision, score: passed / samples.length,
    expected: hex(expected), observed: hex(samples[first < 0 ? 0 : first]), checks: [check] };
}
