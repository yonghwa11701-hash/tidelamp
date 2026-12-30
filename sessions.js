// Session plans. Times are in seconds.
// LINES hold three wordings of every spoken line; sessions rotate through them. After changing one, run make_voice.py.
// breath = slow breathing you can hear. shape = [time, 0..1], the curve on screen.
// beats = [time, Hz] for the optional sleep tones. Study sessions have none on purpose: see EVIDENCE.md.
(function (root) {
  const m = 60;
  const LINES = {
    unwind: [
      ['Find a position you can stay in without effort. There is nothing to get right here.', 'Settle somewhere comfortable. For the next few minutes, nobody needs anything from you.', 'Sit or lie down, whichever feels better. You can shift around whenever you like.'],
      ['Breathe with the soft tone. In as it rises. Slowly out as it falls. If that feels like a strain, just breathe normally.', 'Follow the tone with your breath. Rising, breathe in. Falling, breathe out. Ignore it if it does not suit you.', 'Let the tone set the pace. Breathe in as it climbs. Breathe out as it sinks. Keep it easy, and stop if it feels forced.'],
      ['Let your breath find its own pace now.', 'You can stop following the tone now.', 'Breathe however you like from here.'],
      ['Notice your forehead and your jaw. If they are holding on, let them drop a little.', 'Start at the top of your head. Smooth out your brow. Let your teeth come apart.', 'Let the small muscles around your eyes go quiet. Then your mouth. Then your throat.'],
      ['Now your shoulders. Let the chair or the bed take their weight.', 'Let your shoulders slide down, away from your ears.', 'Feel your back being held up. You can stop holding it yourself.'],
      ['Unclench your hands. Let your stomach go soft.', 'Turn your attention to your hands. Let each finger loosen.', 'Let your arms grow heavy, from the shoulder to the fingertips.'],
      ['Feel how heavy your legs are, all the way down to your feet.', 'Let your knees and your ankles go slack.', 'Notice the weight of your heels. Let your feet fall wherever they want to.'],
      ['If a thought turns up, that is fine. Let it pass by, and listen to the background sound again.', 'Your mind may wander off. When you notice, come back to the sound. That is all there is to do.', 'Plans and worries may drop in. You can leave them for later, and rest here a little longer.'],
      ['I will be quiet now. A soft bell will tell you when it is time to come back.', 'I will leave you in peace for a while. Listen for the bell at the end.', 'The next part is yours. I will ring a soft bell before I speak again.'],
      ['It is nearly time to come back. Let your breathing get a little deeper.', 'We are close to the end now. Take one fuller breath, and let it go.', 'Slowly start to notice the room again. The air, the light, the sounds outside.'],
      ['Move your fingers and your toes. Stretch if you would like to.', 'Roll your shoulders. Turn your head gently from side to side.', 'Wriggle your hands and feet a little, then stretch out slowly.'],
      ['Open your eyes when you are ready. Take your time standing up.', 'Let your eyes open. There is no rush to get up.', 'Come back when it suits you. Move slowly at first.']
    ],
    drift: [
      ['The day is finished. Anything left over can wait until morning.', 'You have done enough for today. Everything else can wait.', 'Nothing more is expected of you tonight.'],
      ['Get comfortable, and let your eyes close.', 'Pull the covers how you like them. Close your eyes.', 'Find the cool side of the pillow, and let your eyes close.'],
      ['Breathe with the soft tone. In as it rises. Slowly out as it falls. If that feels like a strain, just breathe normally.', 'Follow the tone with your breath. Rising, breathe in. Falling, breathe out. Ignore it if it does not suit you.', 'Let the tone set the pace. Breathe in as it climbs. Breathe out as it sinks. Keep it easy, and stop if it feels forced.'],
      ['Let your breath do what it likes now.', 'You can forget about your breath now.', 'No need to follow anything now.'],
      ['Let your face go loose. Your eyelids, your cheeks, your tongue.', 'Let your eyelids grow heavy. Let your jaw hang a little.', 'Feel your head sink into the pillow. Let your face go blank.'],
      ['Let your arms sink into the mattress. They have nothing left to carry.', 'Let your hands lie still, wherever they have landed.', 'Your arms can switch off for the night. First one, then the other.'],
      ['Let your back widen. Let your hips and your legs grow heavy.', 'Feel the bed underneath you, holding all of your weight.', 'Let the heaviness move down. Through your hips. Your knees. Your feet.'],
      ['Picture a place where you once felt completely at ease. Look around it slowly.', 'Imagine a small boat, tied up in still water. You are lying in it, under a blanket.', 'Imagine a quiet path you know well. It is evening, and you are in no hurry.'],
      ['Notice the light there. Notice what the air feels like.', 'It rocks a little, and settles. It rocks a little, and settles.', 'Notice the ground under each step. Notice the sky getting darker.'],
      ['You do not have to try to sleep. Resting is enough.', 'If sleep is slow tonight, that is all right. Lying here is still rest.', 'There is no need to check the time. Let the night look after itself.'],
      ['I will leave you with the sound now. Good night.', 'That is everything for tonight. Good night, and sleep well.', 'I will stop talking now. Good night.']
    ],
    study: [
      ['Choose one thing to work on. Say to yourself what finished will look like.', 'Pick the one thing that matters most right now. Just one.', 'What would you be glad to have done by the next break? Start with that.'],
      ['Put anything you do not need out of reach.', 'Close the tabs you will not use.', 'Turn your phone face down.'],
      ['Take a few slow breaths with the tone. In as it rises. Out as it falls.', 'Before you start, breathe with the tone. Up is in. Down is out.', 'Follow the tone for a minute. Breathe in as it climbs. Breathe out as it sinks.'],
      ['Begin with the smallest next step. I will tell you when it is time for a break.', 'Off you go. If you get stuck, make the next step smaller.', 'Start before you feel ready. I will keep an eye on the time.'],
      ['Time for your break. Stand up, and look at something far away.', 'That is the end of this block. Get up, and fetch some water.', 'Stop there. Leave a note about what comes next, then have a stretch.'],
      ['Your break is almost over. Decide what you will do next.', 'Nearly time to start again. Head back to your seat.', 'One more minute or so. Think about where you will pick things up.']
    ]
  };
  const VERSIONS = 3, clip = (group, i, v) => `${group}-${i}${'abc'[v]}`;
  const BREATH = { slow: { in: 4, out: 6 }, gentle: { in: 3, out: 4 }, off: null };

  // times: one per line. guide/release: which lines start and end the breathing.
  function finish(group, plan, times, guide, release, opts) {
    const v = opts.version || 0, pace = BREATH[opts.breath || 'slow'];
    let cues = times.map((t, i) => ({ t, i })), stages = plan.stages;
    if (pace) {
      const span = plan.breath.to - plan.breath.from, each = pace.in + pace.out;
      plan.breath = { ...pace, from: plan.breath.from, to: plan.breath.from + Math.floor(span / each) * each };
    } else { // leave the breathing out and bring the next lines forward
      const next = (release ?? guide) + 1, gap = times[next] - times[guide], half = plan.duration / 2;
      const move = t => t >= plan.breath.from && t < half ? Math.max(times[guide], t - gap) : t;
      cues = cues.filter(c => c.i !== guide && c.i !== release).map(c => ({ ...c, t: move(c.t) }));
      stages = stages.filter(s => s[1] !== 'Breathing').map(([t, n]) => [move(t), n]);
      plan.shape = plan.shape.map(([t, y]) => [move(t), y]);
      if (plan.beats) plan.beats = plan.beats.map(([t, f]) => [move(t), f]);
      plan.breath = null;
    }
    plan.stages = stages;
    plan.cues = cues.map(c => ({ t: c.t, text: LINES[group][c.i][v], clip: clip(group, c.i, v) }));
    return plan;
  }

  const sessions = {
    unwind: {
      mode: 'sleep', name: 'Unwind', blurb: 'Loosen up, then come back rested', lengths: [10, 20], carrier: 170,
      question: 'How relaxed did you feel after your last Unwind?',
      build(min, opts = {}) {
        const d = min * m;
        return finish('unwind', {
          duration: d, fadeOut: 12, chimes: [d - 80], breath: { from: 42, to: 162 },
          beats: [[0, 11], [4 * m, 7], [d - 2 * m, 6], [d - 20, 11], [d, 11]],
          shape: [[0, .75], [4 * m, .35], [d - 2 * m, .25], [d - 20, .75], [d, .75]],
          stages: [[0, 'Settling'], [42, 'Breathing'], [164, 'Letting go'], [d === 600 ? 299 : 310, 'Resting'], [d - 80, 'Coming back']]
        }, [6, 22, 165, 173, 193, 214, 236, 260, 285, d - 70, d - 44, d - 20], 1, 2, opts);
      }
    },
    drift: {
      mode: 'sleep', name: 'Drift off', blurb: 'Fades to silence, no wake-up', lengths: [30, 45], carrier: 140, askAfterHours: 4,
      question: 'How easily did you fall asleep after your last Drift off?',
      build(min, opts = {}) {
        const d = min * m;
        return finish('drift', {
          duration: d, fadeOut: 5 * m, chimes: [], breath: { from: 58, to: 178 },
          beats: [[0, 9], [6 * m, 5], [15 * m, 2.5], [d, 2]],
          shape: [[0, .8], [7 * m, .45], [15 * m, .2], [d, .04]],
          stages: [[0, 'Winding down'], [58, 'Breathing'], [180, 'Letting go'], [7 * m, 'Drifting'], [d - 5 * m, 'Fading out']]
        }, [8, 24, 38, 181, 190, 216, 244, 276, 316, 356, 396], 2, 3, opts);
      }
    },
    short: study('Short block', 25, 5),
    long: study('Long block', 50, 10)
  };
  function study(name, work, rest) {
    return {
      mode: 'focus', name, blurb: `${work} min work, ${rest} min break`, lengths: [work + rest],
      build(_, opts = {}) {
        const w = work * m, d = (work + rest) * m;
        return finish('study', {
          duration: d, fadeOut: 8, chimes: [w, d - 10], breath: { from: 44, to: 104 },
          shape: [[0, .3], [44, .3], [150, .85], [w - 10, .85], [w + 40, .25], [d, .25]],
          stages: [[0, 'Setting up'], [44, 'Breathing'], [104, 'Work'], [w, 'Break']]
        }, [5, 18, 28, 108, w + 6, d - 45], 2, null, opts);
      }
    };
  }
  root.SESSIONS = sessions;
  root.TideLines = { LINES, VERSIONS, BREATH, clip,
    all: () => Object.entries(LINES).flatMap(([g, lines]) => lines.flatMap((x, i) => x.map((text, v) => ({ name: clip(g, i, v), text, sleep: g !== 'study' })))) };
  if (typeof module !== 'undefined') module.exports = { SESSIONS: sessions, ...root.TideLines };
})(typeof self !== 'undefined' ? self : globalThis);
