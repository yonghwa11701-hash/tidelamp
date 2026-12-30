// Session plans. Times are in seconds.
// cues = [time, line]. breath = slow breathing you can hear. shape = [time, 0..1], the curve on screen.
// beats = [time, Hz] for the optional sleep tones. Study sessions have none on purpose: see EVIDENCE.md.
(function (root) {
  const m = 60;
  const sessions = {
    unwind: {
      mode: 'sleep', name: 'Unwind', blurb: 'Loosen up, then come back rested', lengths: [10, 20], carrier: 170,
      question: 'How relaxed did you feel after your last Unwind?',
      build(min) {
        const d = min * m;
        return {
          duration: d, fadeOut: 12, chimes: [d - 80], breath: { from: 42, to: 162, in: 4, out: 6 },
          beats: [[0, 11], [4 * m, 7], [d - 2 * m, 6], [d - 20, 11], [d, 11]],
          shape: [[0, .75], [4 * m, .35], [d - 2 * m, .25], [d - 20, .75], [d, .75]],
          stages: [[0, 'Settling'], [42, 'Breathing'], [162, 'Letting go'], [320, 'Resting'], [d - 80, 'Coming back']],
          cues: [
            [6, 'Find a position you can stay in without effort. There is nothing to get right here.'],
            [22, 'Breathe with the soft tone. In as it rises. Slowly out as it falls. If that feels like a strain, just breathe normally.'],
            [166, 'Let your breath find its own pace now. Notice your forehead and your jaw. If they are holding on, let them drop a little.'],
            [192, 'Now your shoulders. Let the chair or the bed take their weight.'],
            [214, 'Unclench your hands. Let your stomach go soft.'],
            [236, 'Feel how heavy your legs are, all the way down to your feet.'],
            [262, 'If a thought turns up, that is fine. Let it pass by, and listen to the background sound again.'],
            [294, 'I will be quiet now. A soft bell will tell you when it is time to come back.'],
            [d - 70, 'It is nearly time to come back. Let your breathing get a little deeper.'],
            [d - 44, 'Move your fingers and your toes. Stretch if you would like to.'],
            [d - 20, 'Open your eyes when you are ready. Take your time standing up.']
          ]
        };
      }
    },
    drift: {
      mode: 'sleep', name: 'Drift off', blurb: 'Fades to silence, no wake-up', lengths: [30, 45], carrier: 140, askAfterHours: 4,
      question: 'How easily did you fall asleep after your last Drift off?',
      build(min) {
        const d = min * m;
        return {
          duration: d, fadeOut: 5 * m, chimes: [], breath: { from: 58, to: 178, in: 4, out: 6 },
          beats: [[0, 9], [6 * m, 5], [15 * m, 2.5], [d, 2]],
          shape: [[0, .8], [7 * m, .45], [15 * m, .2], [d, .04]],
          stages: [[0, 'Winding down'], [58, 'Breathing'], [178, 'Letting go'], [7 * m, 'Drifting'], [d - 5 * m, 'Fading out']],
          cues: [
            [8, 'The day is finished. Anything left over can wait until morning.'],
            [24, 'Get comfortable, and let your eyes close.'],
            [38, 'Breathe with the soft tone. In as it rises. Slowly out as it falls. If that feels like a strain, just breathe normally.'],
            [184, 'Let your breath do what it likes now. Let your face go loose. Your eyelids, your cheeks, your tongue.'],
            [214, 'Let your arms sink into the mattress. They have nothing left to carry.'],
            [242, 'Let your back widen. Let your hips and your legs grow heavy.'],
            [274, 'Picture a place where you once felt completely at ease. Look around it slowly.'],
            [314, 'Notice the light there. Notice what the air feels like.'],
            [354, 'You do not have to try to sleep. Resting is enough.'],
            [394, 'I will leave you with the sound now. Good night.']
          ]
        };
      }
    },
    short: study('Short block', 25, 5),
    long: study('Long block', 50, 10)
  };
  function study(name, work, rest) {
    return {
      mode: 'focus', name, blurb: `${work} min work, ${rest} min break`, lengths: [work + rest],
      build() {
        const w = work * m, d = (work + rest) * m;
        return {
          duration: d, fadeOut: 8, chimes: [w, d - 10], breath: { from: 44, to: 104, in: 4, out: 6 },
          shape: [[0, .3], [44, .3], [150, .85], [w - 10, .85], [w + 40, .25], [d, .25]],
          stages: [[0, 'Setting up'], [44, 'Breathing'], [104, 'Work'], [w, 'Break']],
          cues: [
            [5, 'Choose one task. Say to yourself what finished will look like.'],
            [18, 'Put anything you do not need out of reach.'],
            [28, 'Take six slow breaths with the tone. In as it rises. Out as it falls.'],
            [108, 'Begin with the smallest next step. I will tell you when it is time for a break.'],
            [w + 6, 'Time for your break. Stand up, and look at something far away.'],
            [d - 45, 'Your break is almost over. Decide what you will do next.']
          ]
        };
      }
    };
  }
  root.SESSIONS = sessions;
  if (typeof module !== 'undefined') module.exports = sessions;
})(typeof self !== 'undefined' ? self : globalThis);
