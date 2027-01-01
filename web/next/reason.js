/* Why each pick is here, in words. It writes after the engines have chosen and can't change what they chose.
   A reason is what the title is (written by hand, in words.js) and then why it suits this person, which is put together
   here from things that are true: words both titles carry, film-tone's numbers, a show's stopping notes, and what the
   person tapped or loved. No page code, so Node can test it. */
(function (root) {
  const E = root.Engine || require('../engine.js');
  const MOST = 24, SHORT = 17;
  const count = s => s.split(/\s+/).filter(Boolean).length;

  /* Our feel words as things a title can have. One without a noun is only ever used as it is. */
  const NOUN = {
    tense: 'tension', dark: 'darkness', warm: 'warmth', funny: 'humor', sad: 'sadness', scary: 'scares', violent: 'violence', romantic: 'romance',
    'action-packed': 'action', twisty: 'twists', atmospheric: 'atmosphere', stylish: 'style', lonely: 'loneliness',
    satirical: 'satire', gory: 'gore', 'full of schemes': 'scheming', hopeful: 'hope'
  };
  /* The ones a film can have plenty of without it sounding like a warning. */
  const PLENTY = ['tense', 'warm', 'funny', 'scary', 'romantic', 'action-packed', 'twisty', 'atmospheric', 'stylish', 'satirical', 'gory', 'full of schemes', 'hopeful'];
  /* film-tone's scales: as an adjective, more of it, and the thing itself. Kept in step with SCALES in build_words.py. */
  const SCALE = {
    bleak: ['bleak', 'bleaker', 'bleakness'], tense: ['tense', 'tenser', 'tension'], scary: ['scary', 'scarier', 'horror'], violent: ['violent', 'more violent', 'violence'],
    warm: ['warm', 'warmer', 'warmth'], sad: ['sad', 'sadder', 'sadness'], sentimental: ['sentimental', 'more sentimental', 'sentiment'],
    funny: ['funny', 'funnier', 'humor'], romantic: ['romantic', 'more romantic', 'romance'], surreal: ['strange', 'stranger', 'strangeness'], meditative: ['quiet', 'quieter', 'quiet']
  };
  /* The feel word each scale was checked against. A comparison speaks of what they tapped before anything else. */
  const WORD = { bleak: 'dark', surreal: 'weird', meditative: 'slow-burning' };
  const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const say = n => NUMBER[n] || String(n), cap = E.cap, name = E.name;

  /* film-tone's numbers for a measured film, or null. An estimate is never compared with anything. */
  function numbers(f, words) {
    const s = words?.scales, packed = s && f.id && Object.hasOwn(s.films, f.id) ? s.films[f.id] : null;
    if (!packed) return null;
    const raw = atob(packed);
    return Object.fromEntries(s.names.map((n, j) => [n, (raw.charCodeAt(j) << 24 >> 24) / 10]));
  }
  /* How two measured films compare: what they have alike, and what f has much more or less of. Strongest first. */
  function against(f, a, words) {
    const x = numbers(f, words), y = numbers(a, words), out = { as: [], more: [], less: [] };
    if (!x || !y) return out;
    for (const s in x) {
      if (!SCALE[s]) continue;
      const d = x[s] - y[s];
      if (Math.abs(d) <= 0.35 && x[s] >= 1 && y[s] >= 1) out.as.push([s, Math.min(x[s], y[s])]);
      else if (d >= 0.75 && x[s] >= 1.5) out.more.push([s, d]);
      else if (d <= -0.75 && y[s] >= 1.5) out.less.push([s, -d]);
    }
    for (const k in out) out[k] = out[k].sort((p, q) => q[1] - p[1]).map(p => p[0]);
    return out;
  }

  /* A show's time, in words: where to stop, how it ends, how soon it hooks. Or null where the facts line says enough. */
  function time(item, facts, plan, entry) {
    if (!facts) return null;
    if (plan.stops && entry?.[4]) return [entry[4], entry[5]];
    if (plan.stops) return plan.resolves ? [`${plan.seasons > 1 ? `Seasons 1 to ${plan.seasons} are` : 'Season 1 is'} a whole story, so you can stop there.`, `Stop after season ${plan.seasons}.`]
      : [`The best of it ends with season ${plan.seasons}.`, `Stop after season ${plan.seasons}.`];
    if (plan.declines) return [`The best run ends after season ${item.stop}, though the story goes on to finish.`, `Best up to season ${item.stop}.`];
    if (item.end === 'C') return [`Canceled after ${item.eps} episodes, so there's no proper ending.`, 'Canceled, with no proper ending.'];
    if (item.hook >= 3) return [`Give it ${say(item.hook)} episodes before you decide.`, `Give it ${say(item.hook)} episodes.`];
    if (item.end === 'O') return ["It's still going, so there's no ending yet.", 'Still going.'];
    if (item.seasons === 1) return item.eps <= 10 ? [`${cap(say(item.eps))} episodes, and it's complete.`, `${cap(say(item.eps))} episodes.`] : [`One season, and it's complete.`, 'One season, complete.'];
    return [`${cap(say(item.seasons))} seasons, and it's finished.`, `${cap(say(item.seasons))} seasons, finished.`];
  }

  /* Every true second sentence for a pick, best first for its role: [pattern, titles named, text, text for Compare]. */
  function lines(p, round) {
    const { role, item } = p, { words, without } = round, tv = round.kind === 'tv', out = [], either = (...ways) => ways[item.i % ways.length], add = (pattern, names, text, short = text) => out.push({ pattern, names, text, short });
    const entry = own(words, round.kind, item), home = role === 'safe' || role === 'start', away = role === 'bridge';
    const from = away ? round.genre || round.first : null, tapped = round.traits, mine = ws => ws.find(w => tapped?.includes(w) && NOUN[w]), clock = tv ? time(item, p.facts, p.plan, entry) : null;
    const tail = clock ? ' ' + clock[0] : '', quick = clock ? ' ' + clock[1] : '';
    const shared = (a, n = 2) => E.sharedTraits(item, a, n, from || undefined, without);
    if (p.next) add('next', [p.next], `${round.people > 1 ? 'One of you' : 'You'} loved ${name(p.next)}. This is the next one.`);
    const aside = () => entry?.[2] && add('aside', [], entry[2], entry[3]);
    /* Where to stop, or that there is no ending, matters more than anything else about a show. */
    if (clock && (p.plan.stops || item.end === 'C')) add('time', [], clock[0], clock[1]);
    if (!home && !away) aside();

    for (const a of round.people > 1 ? [] : p.loved) {
      if (a.i === item.i) continue;
      const { as } = against(item, a, words), both = shared(a).map(w => NOUN[w]).filter(Boolean);
      if (as.length) add('loved-as', [a], `You loved ${name(a)}, and this is just as ${SCALE[as[0]][0]}.${tail}`, `You loved ${name(a)}.${quick}`);
      else if (both.length > 1) add('loved-shared', [a], `You loved ${name(a)}, and this has the same mix of ${both[0]} and ${both[1]}.${tail}`, `You loved ${name(a)}.${quick}`);
    }
    const near = p.near.filter(a => a.i !== item.i), closest = near.find(a => shared(a).length), ws = closest ? shared(closest) : [], list = ws.length ? E.and(ws) : '';
    const nouns = ws.map(w => NOUN[w]).filter(Boolean), fresh = (item.tags || []).filter(t => t[1] >= 2 && PLENTY.includes(t[0]) && t[0] !== without && !near.some(a => (a.tags || []).some(x => x[0] === t[0]))).map(t => NOUN[t[0]]);
    const wanted = mine(ws), other = nouns.find(x => x !== NOUN[wanted]);

    if (away) {
      aside();
      if (list && tapped) {
        if (fresh.length && !tv) add('still-more', [], either(`Still ${ws[0]}, this time with plenty of ${fresh[0]}.`, `Still ${ws[0]}, with some ${fresh[0]} on top.`, `${cap(fresh[0])} this time, and still ${ws[0]}.`), `Still ${ws[0]}.`);
        const less = near.map(a => against(item, a, words).less).filter(x => x.length);
        if (!tv && less.length === near.length && less[0] && SCALE[less[0][0]] && !ws.includes(less[0][0]) && less.every(x => x.includes(less[0][0]))) add('still-less', [], `Still ${ws[0]}, with far less ${SCALE[less[0][0]][2]}.`, `Still ${ws[0]}.`);
        if (round.genre && nouns.length && !words?.also?.[`${item.t}|${item.y}`]?.includes(round.genre)) add('leaves', [], either(`It leaves ${E.noun(from)} behind and keeps the ${nouns[0]}.`, `A break from ${E.noun(from)}, with the ${nouns[0]} intact.`, `A change of genre, but the ${nouns[0]} ${['scares', 'twists'].includes(nouns[0]) ? 'carry' : 'carries'} over.`) + tail, `It keeps the ${nouns[0]}.${quick}`);
        add('still', [], `Still ${list}, in a different sort of ${tv ? 'show' : 'film'}.${tail}`, `Still ${ws[0]}.${quick}`);
        if (tv) add('still-time', [], `Still ${list}.${tail}`, `Still ${ws[0]}.${quick}`);
      }
      if (clock) add('time', [], clock[0], clock[1]);
      return out;
    }
    /* What they tapped is spoken of as a group, never by title: a poster they picked may be one they haven't seen.
       So a comparison has to hold for all of it. */
    const all = tv || !tapped ? [] : near.map(a => against(item, a, words)), every = of => all.length ? all[0][of].filter(s => all.every(x => x[of].includes(s))) : [];
    const as = every('as').find(s => tapped.includes(WORD[s] || s)), more = every('more')[0], less = every('less')[0];
    if (as) {
      const alike = SCALE[as][0], short = `As ${alike} as your picks.`;
      if (more) add('as-more', [], `As ${alike} as the ones you picked, and a lot ${SCALE[more][1]}.`, short);
      else if (less) add('as-less', [], `As ${alike} as the ones you picked, with far less ${SCALE[less][2]}.`, short);
      if (!entry) add('as', [], `Every bit as ${alike} as the ones you picked.`, short);
    }
    if (home) aside();
    const like = list && tapped && either(`${cap(list)}, in the spirit of what you picked.`, `${cap(list)}, much like the ones you picked.`) + tail;
    if (list && home) {
      if (wanted && other) add('nouns', [], either(`It has the ${NOUN[wanted]} you picked, and some ${other} too.`, `You asked for ${NOUN[wanted]}. This comes with some ${other}.`) + tail, `The ${NOUN[wanted]} you picked.${quick}`);
      if (like) add('spirit', [], like, `${cap(ws[0])}, like your picks.${quick}`);
      if (wanted) add('picked', [], `There's plenty of the ${NOUN[wanted]} you picked.${tail}`, `The ${NOUN[wanted]} you picked.${quick}`);
    }
    if (!home && wanted && fresh.length) add('but', [], either(`It has the ${NOUN[wanted]} you picked, with some ${fresh[0]} of its own.`, `You asked for ${NOUN[wanted]}. This brings some ${fresh[0]} as well.`) + tail, `${cap(ws[0])}, with some ${fresh[0]}.${quick}`);
    if (!home && !away && like) add('spirit', [], like, `${cap(ws[0])}, like your picks.${quick}`);
    const strong = (item.tags || []).filter(t => t[1] >= 2 && t[0] !== without && !t[0].startsWith('about ')).slice(0, 2).map(t => t[0]);
    if (!home && !list && strong.length) add('else', [], `Something different: ${E.and(strong)}.${tail}`, `${cap(strong[0])}.${quick}`);
    if (clock) add('time', [], clock[0], clock[1]);
    if (list) add('plain', [], tapped ? `It's ${list}, like the ones you picked.` : `It's ${list}.`, `${cap(list)}.`);
    return out;
  }

  /* The engine's own reason, if it names nothing they haven't said they love. */
  const unnamed = p => { const why = (p.why || '').replace(/ ?[^.]*gamble\.$/, ''); return p.near.some(a => why.includes(name(a)) && !p.loved.some(l => l.i === a.i)) ? '' : why; };

  const own = (words, kind, item) => { const all = words?.[kind], key = `${item.t}|${item.y}`; return all && Object.hasOwn(all, key) ? all[key] : null; };

  /* The reasons for a round, together, so no two are put together alike, and a second title is named only when there is nothing else to say.
     round: { kind, genre, first, traits, without, people, words, picks: [{ role, item, near, loved, next, less, facts, plan, why, keep }] }
       traits: the words of the group they tapped, or nothing if they left it to us.
       near: what was tapped, which is never named. loved: loved titles close to this one. next: the earlier film it follows.
       why: the engine's own reason, for a title with nothing better.
       less: a niche it couldn't meet. keep: a reason already on screen, which stays as it is.
     Each answer is { text, short, pattern, names, tells, tellsShort }. tells: it gives the show's stopping advice itself. */
  function set(round) {
    const used = new Set(round.picks.map(p => p.keep?.pattern)), named = new Set(round.picks.flatMap(p => p.keep?.names || []));
    return round.picks.map(p => {
      if (p.keep) return p.keep;
      if (!p.item) return null;
      const entry = own(round.words, round.kind, p.item), less = p.less ? `Less ${p.less} than you asked. ` : '', about = entry ? entry[0] + ' ' : '', brief = entry ? entry[1] + ' ' : '';
      const room = MOST - count(less + about), fits = x => count(x.text) <= room && (!entry || !x.names.some(a => round.picks.some(q => q.item === a)));
      const all = lines(p, round).filter(fits), free = all.filter(x => !x.names.length || x.pattern === 'next' || !named.size);
      const one = free.find(x => x.pattern === 'aside' || !used.has(x.pattern)) || free[0] || all.find(x => !used.has(x.pattern)) || all[0] || { pattern: '', names: [], text: entry ? '' : unnamed(p) || 'A good one for tonight.', short: '' };
      if (one.pattern) used.add(one.pattern);
      for (const a of one.names) named.add(a.i);
      const clock = round.kind === 'tv' ? time(p.item, p.facts, p.plan, entry) : null, tells = !clock || one.text.includes(clock[0]);
      const short = [brief + (entry && !/^(next|loved|time)/.test(one.pattern) ? entry[3] : one.short), brief + (clock?.[1] || ''), brief].map(s => s.trim()).find(s => s && count(s) <= SHORT);
      const said = entry ? short : count(one.text) <= SHORT ? one.text : one.short;
      return { text: (less + about + one.text).trim(), short: said, pattern: one.pattern, names: one.names.map(a => a.i), tells, tellsShort: !clock || said.includes(clock[1]) || said.includes(clock[0]) };
    });
  }

  const api = { set, numbers, against, time, SCALE, NOUN, MOST, SHORT };
  root.Reason = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
