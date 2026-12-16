// Hand Music, ported from the original React app (github.com/ebeetles/handmusic)
// to plain JavaScript so it can run inside this page. Same gesture mappings.
// Libraries load only when the visitor presses Start.
(function () {
  const LIBS = [
    "https://cdn.jsdelivr.net/npm/tone@14.8.26/build/Tone.js",
    "https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils@0.3.1675466862/camera_utils.js",
    "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/hands.js",
  ];
  const HANDS_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/";

  const SCALES = {
    ionian: [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84],
    dorian: [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86],
    phrygian: [64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88],
    lydian: [65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89],
    mixolydian: [67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89, 91],
    aeolian: [69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89, 91, 93],
    locrian: [71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89, 91, 93, 95],
    blues: [58, 60, 63, 65, 66, 67, 70, 72, 75],
  };

  function loadScript(src) {
    return new Promise((ok, fail) => {
      if (document.querySelector(`script[src="${src}"]`)) return ok();
      const s = document.createElement("script");
      s.src = src; s.crossOrigin = "anonymous";
      s.onload = ok; s.onerror = () => fail(new Error("Could not load " + src));
      document.head.appendChild(s);
    });
  }

  const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  window.mountHandMusic = function (root) {
    const startBtn = root.querySelector("[data-hm-start]");
    const stopBtn = root.querySelector("[data-hm-stop]");
    const status = root.querySelector("[data-hm-status]");
    const stage = root.querySelector("[data-hm-stage]");
    const canvas = root.querySelector("canvas");
    const video = root.querySelector("video");
    const keySel = root.querySelector("[data-hm-key]");
    const modeSel = root.querySelector("[data-hm-mode]");
    const waveSel = root.querySelector("[data-hm-wave]");
    const ctx = canvas.getContext("2d");

    let camera = null, hands = null, synth = null, chordSynth = null, fx = [];
    let running = false;

    function scale() {
      const shift = parseInt(keySel.value, 10) || 0;
      return SCALES[modeSel.value].map((n) => n + shift);
    }

    function teardown() {
      running = false;
      try { camera && camera.stop(); } catch (e) {}
      const stream = video.srcObject;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      try { synth && synth.triggerRelease(); chordSynth && chordSynth.releaseAll(); } catch (e) {}
      [synth, chordSynth, ...fx].forEach((n) => { try { n && n.dispose(); } catch (e) {} });
      synth = chordSynth = null; fx = [];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      stage.hidden = true; stopBtn.hidden = true; startBtn.hidden = false;
      status.textContent = "";
    }

    async function start() {
      startBtn.disabled = true;
      status.textContent = "Loading the hand tracker…";
      try {
        for (const src of LIBS) await loadScript(src);
        await Tone.start();
      } catch (e) {
        status.textContent = "Couldn't load the libraries. Check your connection and try again.";
        startBtn.disabled = false;
        return;
      }

      const T = window.Tone;
      const wah = new T.AutoWah({ baseFrequency: 100, octaves: 6, sensitivity: 0, Q: 2, gain: 2, wet: 0.5 }).toDestination();
      const tremolo = new T.Tremolo(0, 1).toDestination().start();
      const panner = new T.Panner(0).toDestination();
      const distortion = new T.Distortion({ distortion: 0, oversample: "none" }).toDestination();
      fx = [wah, tremolo, panner, distortion];
      synth = new T.Synth();
      synth.connect(wah); synth.connect(distortion); synth.connect(tremolo); synth.connect(panner);
      synth.oscillator.type = waveSel.value;
      synth.set({ envelope: { attack: 0, decay: 0, sustain: 0.5, release: 0 } });
      synth.volume.value = -10;
      chordSynth = new T.PolySynth().toDestination();
      chordSynth.set({ envelope: { attack: 0, decay: 0, sustain: 0.5, release: 0 } });
      chordSynth.volume.value = -15;

      let volume = 0, rootIndex = null, currChord = [], playing = false;

      hands = hands || new window.Hands({ locateFile: (f) => HANDS_BASE + f });
      hands.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      hands.onResults((res) => {
        if (!running) return;
        const w = canvas.width, h = canvas.height;
        ctx.fillStyle = "#040b18"; ctx.fillRect(0, 0, w, h);
        const lms = res.multiHandLandmarks || [];
        if (lms.length) playing = true;
        const gs = scale();

        lms.forEach((L, i) => {
          const side = res.multiHandedness[i].label;
          if (side === "Left") {
            // Effects hand: rotation = volume, pinches = wah / tremolo / distortion / glide.
            wah.sensitivity = Math.min(Math.max((0.2 - dist3(L[4], L[17])) / 0.2, 0), 1) * 10;
            tremolo.frequency.value = Math.floor(dist3(L[8], L[4]) * 20);
            synth.portamento = dist3(L[20], L[0]) < 0.2 ? 0.07 : 0;
            distortion.distortion = Math.min(Math.max((0.3 - dist3(L[12], L[0])) / 0.15, 0), 1);
            const deg = ((-Math.atan2(L[9].y - L[0].y, L[9].x - L[0].x) * 180) / Math.PI) % 360;
            volume = Math.floor((deg / 360) * 30 - 10);
          } else {
            // Melody hand: height = pitch, horizontal position = stereo pan.
            const x = Math.min(Math.max(L[0].x, 0), 1);
            panner.pan.value = -(x * 2 - 1);
            synth.volume.rampTo(volume, 0.1);
            const y = L[0].y, wr = L[0];
            if (wr.x > 0 && wr.y > 0 && wr.x < 1 && wr.y < 1) {
              let note = null;
              if (dist2(L[7], wr) > 0.25) {
                note = T.Frequency(gs[gs.length - 1] - Math.floor(y * 12), "midi").toNote();
              } else if (dist2(L[4], L[17]) > 0.18) {
                const vi = Math.max(0, gs.length - 1 - Math.floor(y * 9));
                note = T.Frequency(gs[vi], "midi").toNote();
              }
              if (note) synth.triggerAttack(note); else synth.triggerRelease();

              if (dist2(L[12], wr) > 0.14 && dist2(L[16], wr) > 0.14) {
                const r = 8 - Math.floor(y * 8);
                if (rootIndex !== r) {
                  rootIndex = r;
                  chordSynth.triggerRelease(currChord);
                  const chord = [];
                  for (let k = 0; k < 4; k++) {
                    let ci = r + 2 * k;
                    while (ci > gs.length - 1) ci -= gs.length - 1;
                    chord.push(T.Frequency(gs[Math.max(0, ci)], "midi").toNote());
                  }
                  chordSynth.triggerAttack(chord);
                  currChord = chord;
                }
              }
            }
          }
          ctx.fillStyle = side === "Right" ? "#ffffff" : "#8cc4ef";
          for (const p of L) {
            ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 6, 0, Math.PI * 2); ctx.fill();
          }
        });

        if (!lms.length && playing) {
          synth.triggerRelease(); chordSynth.triggerRelease(currChord); playing = false;
        }
      });

      stage.hidden = false;
      const rect = canvas.parentElement.getBoundingClientRect();
      canvas.width = Math.round(rect.width); canvas.height = Math.round(rect.height);
      running = true;
      camera = new window.Camera(video, {
        onFrame: async () => { if (running) await hands.send({ image: video }); },
        width: 640, height: 480,
      });
      try {
        await camera.start();
        status.textContent = "Show both hands to the camera.";
        startBtn.hidden = true; stopBtn.hidden = false;
      } catch (e) {
        status.textContent = "Camera access was blocked, so Hand Music can't see your hands.";
        teardown();
      }
      startBtn.disabled = false;
    }

    waveSel.addEventListener("change", () => { if (synth) synth.oscillator.type = waveSel.value; });
    startBtn.addEventListener("click", start);
    stopBtn.addEventListener("click", teardown);
    return teardown; // caller stops the camera when leaving the page
  };
})();
