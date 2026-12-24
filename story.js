export const example = 'Yuvraj is sitting on a bench in Shivaji Park, Mumbai. He sees Sachin Tendulkar practising, walks over, and asks for cricket tips.';

export class InputError extends Error {}

export function requireInput(condition, message) {
  if (!condition) throw new InputError(message);
}

export function text(value, label, limit = 500) {
  requireInput(typeof value === 'string' && value.trim() && value.length <= limit,
    `${label} must contain 1 to ${limit} characters.`);
  return value.trim();
}

export function constraints(idea, count = 3) {
  requireInput(Number.isInteger(count) && count >= 1 && count <= 6, 'Choose 1 to 6 episodes.');
  return { idea: text(idea, 'Idea'), count };
}

// Deterministic local writer. A fact becomes available only AFTER its episode.
export function write(idea, count) {
  const park = /cricket|shivaji park/i.test(idea);
  const lead = /\byuvraj\b/i.test(idea) ? 'Yuvraj' :
    idea.match(/^(?!(?:A|An|The|In|On|One|At|Two)\b)[A-Z][\p{L}'-]{1,24}\b/u)?.[0] || 'Ari';
  const mentor = /sachin/i.test(idea) ? 'Sachin Tendulkar' : 'the coach';
  const place = park ? 'Shivaji Park' : 'The lookout';
  const assets = {
    lead: { name: lead, type: 'Character', color: '#235dce', description: 'Team shirt with white twin stripes; front view.' },
    guide: { name: park ? 'Coach' : 'Guide', type: 'Character', color: '#e86042', description: 'Round marker with a white seam.' },
    place: { name: place, type: 'Location', color: '#538569', description: park ? 'Bench to the left of the practice nets, warm afternoon.' : 'Hilltop above a distant city, warm afternoon.' },
    prop: { name: park ? 'Cricket bat' : 'Compass', type: 'Prop', color: '#ffcd79', description: park ? 'Willow blade and a dark grip.' : 'Brass dial and a dark needle.' },
  };
  const beats = park ? [
    ['An unexpected meeting', `${lead} meets ${mentor} at the nets and asks for a tip.`,
      `${lead} learns to keep a still head and watch the ball.`,
      `${lead} spots ${mentor} and rises from the bench, empty-handed. ${lead} walks to the nets to ask for advice.`,
      `${lead}: Could you show me how to time the ball?`,
      `${mentor} demonstrates a balanced stance with the bat. ${lead} watches the line of the ball.`,
      `${mentor}: Keep your head still. Watch the ball right onto the bat.`],
    ['One ball at a time', `${lead} practises the still-head tip at the nets.`,
      `${lead} times three straight drives in practice.`,
      `${lead} collects a bat at the nets. ${lead} repeats the still-head drill, missing the first ball.`,
      `${lead}: Eyes down. Head still. Again.`,
      `${lead} watches the next three deliveries onto the bat and drives straight.`,
      `${lead}: Three in a row! Now to try it under pressure.`],
    ['The last delivery', `${lead} puts the practice drill to work in a match.`,
      `${lead} uses the drill to hit the winning boundary.`,
      `With four needed, ${lead} takes guard. ${lead} remembers the three drives in the nets.`,
      `${lead}: Same as practice. Watch it all the way.`,
      `${lead} holds steady, drives through the gap and hears the crowd erupt.`,
      `Teammate: Four! You did it!`],
  ] : [
    ['A first clue', idea, `${lead} discovers a compass pointing toward the goal.`,
      `${idea} ${lead} sets out to investigate.`, `${lead}: Where do I start?`,
      `A guide offers ${lead} a compass and points beyond the lookout.`, 'Guide: Follow the needle at dusk.'],
    ['Off the map', `${lead} tests the compass on a difficult detour.`, `${lead} finds a hidden route.`,
      `${lead} follows the compass until the trail disappears.`, `${lead}: The needle still points ahead.`,
      `A turn in the fading light reveals a path under the ridge.`, `${lead}: There is another way!`],
    ['On the other side', `${lead} follows the hidden route to resolve the original quest.`, `${lead} completes the quest.`,
      `${lead} enters the hidden route with the compass.`, `${lead}: This must be it.`,
      `${lead} reaches the destination and signals the guide.`, `${lead}: We made it. I can see the lookout!`],
  ];
  const episodes = [];
  for (let n = 1; n <= count; n++) {
    const prior = episodes.map(e => e.fact);
    const [title, brief, fact, action, dialogue, payoff, line] = beats[n - 1] ?? [
      `Passing it on • ${n}`, `${lead} shares the last lesson with newcomer ${n - 3}.`,
      `${lead} helps newcomer ${n - 3} succeed.`, `${lead} recalls: ${prior.at(-1)} A newcomer asks for help.`,
      `${lead}: Let me show you.`, `The newcomer repeats the lesson with ${lead}.`, 'Newcomer: I can do it now!',
    ];
    const locations = park ? [['Bench, Shivaji Park', 'Practice nets'], ['Nets entrance', 'Batting crease'],
      ['Shivaji Park oval', 'Match pitch']][n - 1] : [['The lookout', 'Hilltop trail'], ['End of the trail', 'Ridge'],
      ['Hidden path', 'Far summit']][n - 1];
    episodes.push({ n, title, brief, prior, fact, scenes: [
      { location: locations?.[0] ?? place, action, dialogue },
      { location: locations?.[1] ?? place, action: payoff, dialogue: line },
    ] });
  }
  return { title: park ? `An afternoon at ${place}` : idea.slice(0, 55), park, assets, episodes };
}

export function sceneFields(scene) {
  return { location: text(scene.location, 'Location', 80), action: text(scene.action, 'Action', 600),
    dialogue: text(scene.dialogue, 'Dialogue') };
}

export function shotAction(scene, number) {
  if (number === 3) return scene.action;
  const split = scene.action.search(/[.!?]\s+\S/);
  if (split < 0) return number === 1 ? `Establish ${scene.location}.` : scene.action;
  return number === 1 ? scene.action.slice(0, split + 1) : scene.action.slice(split + 1).trim();
}

export function direct(episode, park) {
  const [first, second] = episode.scenes;
  const states = park ? [
    ['Seated, empty-handed', 'Standing beside bench', 'Beside the nets', 'Tip learned'],
    ['At nets, empty-handed', 'Bat in hand', 'First ball missed', 'Three straight drives'],
    ['Waiting to bat', 'Taking guard', 'Ready for delivery', 'Boundary scored'],
  ][episode.n - 1] : [
    ['At lookout', 'Searching', 'Guide in sight', 'Compass acquired'],
    ['Holding compass', 'On trail', 'Trail lost', 'Route discovered'],
    ['On hidden path', 'Crossing ridge', 'Summit in sight', 'Quest completed'],
  ][episode.n - 1];
  const [start, middle, end, result] = states ?? ['Waiting', 'Greeting newcomer', 'Demonstrating', 'Lesson passed on'];
  const refs = ['place', 'lead'];
  const extra = episode.n === 1 ? 'guide' : 'prop';
  return [
    { camera: 'Wide', start, end: middle, assets: refs },
    { camera: 'Tracking', start: middle, end, assets: [...refs, extra] },
    { camera: 'Close-up', start: end, end: result, assets: [...refs, 'prop', ...(extra === 'guide' || episode.n > 3 ? ['guide'] : [])] },
  ].map((shot, index) => ({
    ...shot, number: index + 1, scene: index === 2 ? 2 : 1,
    action: shotAction(index === 2 ? second : first, index + 1),
    location: index === 2 ? second.location : first.location, duration: index === 1 ? 3 : 2,
    cut: index !== 1, carry: false,
  }));
}

export function validateShots(shots, catalog) {
  requireInput(shots.length === 3, 'Expected three shots per episode.');
  for (const [i, shot] of shots.entries()) {
    requireInput(shot.number === i + 1 && shot.scene === (i === 2 ? 2 : 1), 'Invalid shot order.');
    for (const key of ['camera', 'action', 'location', 'start', 'end']) text(shot[key], key, key === 'action' ? 600 : 80);
    requireInput(Number.isInteger(shot.duration) && shot.duration >= 1 && shot.duration <= 10, 'Duration must be 1–10 seconds.');
    requireInput(Array.isArray(shot.assets) && shot.assets.includes('lead') && shot.assets.includes('place') &&
      shot.assets.every(id => Object.hasOwn(catalog, id)), 'Unresolved asset reference.');
    requireInput(typeof shot.cut === 'boolean' && typeof shot.carry === 'boolean' && !(shot.carry && (shot.cut || !i)),
      'A cut cannot use the previous final frame.');
    requireInput(shot.cut || (shots[i - 1]?.scene === shot.scene && shots[i - 1].end === shot.start),
      `Shot ${i + 1} must match the previous ending state or start with a cut.`);
  }
}

export function planSeries(story, count) {
  text(story.title, 'Title');
  requireInput(story.episodes.length === count, 'Incorrect episode count.');
  for (const asset of Object.values(story.assets)) {
    text(asset.name, 'Reference');
    text(asset.description, 'Reference description');
    requireInput(/^#[\da-f]{6}$/i.test(asset.color), 'Invalid reference color.');
  }
  const facts = [];
  return story.episodes.map((episode, index) => {
    requireInput(episode.n === index + 1 && episode.scenes.length === 2 &&
      JSON.stringify(episode.prior) === JSON.stringify(facts), 'Invalid scene order or story history.');
    text(episode.title, 'Episode title');
    text(episode.brief, 'Brief');
    facts.push(text(episode.fact, 'Fact'));
    episode.scenes.forEach(sceneFields);
    const shots = direct(episode, story.park);
    validateShots(shots, story.assets);
    return shots;
  });
}
