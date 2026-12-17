
/* ============================================================================
   RITMO — INTERAKTIVNI VEKTORSKI NOTNI EDITOR (EU H/B, PREDZNACI, TIPKOVNICA)
   ============================================================================ */

const RitmoNotation = (() => {
  // Key signatures: number of sharps (>0) or flats (<0), plus canonical tonic semitone
  // EU naming: H = B natural (11), B = Bb (10)
  const KEY_SIGS = {
    "C":   { acc:  0, semi: 0,  minor: false },
    "G":   { acc:  1, semi: 7,  minor: false },
    "D":   { acc:  2, semi: 2,  minor: false },
    "A":   { acc:  3, semi: 9,  minor: false },
    "E":   { acc:  4, semi: 4,  minor: false },
    "H":   { acc:  5, semi: 11, minor: false },
    "F#":  { acc:  6, semi: 6,  minor: false },
    "F":   { acc: -1, semi: 5,  minor: false },
    "B":   { acc: -2, semi: 10, minor: false },
    "Eb":  { acc: -3, semi: 3,  minor: false },
    "Ab":  { acc: -4, semi: 8,  minor: false },
    "Db":  { acc: -5, semi: 1,  minor: false },
    "Gb":  { acc: -6, semi: 6,  minor: false },
    "Am":  { acc:  0, semi: 9,  minor: true  },
    "Em":  { acc:  1, semi: 4,  minor: true  },
    "Hm":  { acc:  2, semi: 11, minor: true  },
    "F#m": { acc:  3, semi: 6,  minor: true  },
    "C#m": { acc:  4, semi: 1,  minor: true  },
    "G#m": { acc:  5, semi: 8,  minor: true  },
    "D#m": { acc:  6, semi: 3,  minor: true  },
    "Dm":  { acc: -1, semi: 2,  minor: true  },
    "Gm":  { acc: -2, semi: 7,  minor: true  },
    "Cm":  { acc: -3, semi: 0,  minor: true  },
    "Fm":  { acc: -4, semi: 5,  minor: true  },
    "Bm":  { acc: -5, semi: 10, minor: true  },
    "Ebm": { acc: -6, semi: 3,  minor: true  }
  };

  // Order of sharps & flats on Treble Clef as diatonic steps from E4 (E4=0, F4=1, ..., F5=8)
  // Sharps: F5(8), C5(5), G5(9), D5(6), A4(3), E5(7)
  const SHARP_STEPS_E4 = [8, 5, 9, 6, 3, 7];
  const SHARP_LETTERS  = [3, 0, 4, 1, 5, 2]; // F, C, G, D, A, E (0=C..6=H)
  // Flats: H4(4), E5(7), A4(3), D5(6), G4(2), C5(5)
  const FLAT_STEPS_E4  = [4, 7, 3, 6, 2, 5];
  const FLAT_LETTERS   = [6, 2, 5, 1, 4, 0]; // H, E, A, D, G, C

  const LETTER_STEP = { C:0, D:1, E:2, F:3, G:4, A:5, B:6, H:6 };
  const STEP_TO_SEMI = [0, 2, 4, 5, 7, 9, 11];
  const STEP_TO_LETTER = ["C","D","E","F","G","A","H"];

  const ALL_KEYS = [
    "C","G","D","A","E","H","F#","F","B","Eb","Ab","Db","Gb",
    "Am","Em","Hm","F#m","C#m","G#m","D#m","Dm","Gm","Cm","Fm","Bm","Ebm"
  ];

  function getKeyInfo(keyStr) {
    return KEY_SIGS[keyStr] || KEY_SIGS["C"];
  }

  function transposeKeyName(keyStr, semis) {
    if (!semis) return KEY_SIGS[keyStr] ? keyStr : "C";
    const info = getKeyInfo(keyStr);
    const targetSemi = ((info.semi + semis) % 12 + 12) % 12;
    const candidates = Object.entries(KEY_SIGS)
      .filter(([, v]) => v.semi === targetSemi && v.minor === info.minor)
      .sort((a, b) => Math.abs(a[1].acc) - Math.abs(b[1].acc));
    return candidates.length ? candidates[0][0] : "C";
  }

  function getKeyDefaultAlterations(accCount) {
    // Returns array[7] for letters C..H: -1 (flat), 0 (natural), +1 (sharp)
    const arr = [0, 0, 0, 0, 0, 0, 0];
    if (accCount > 0) {
      for (let i = 0; i < Math.min(6, accCount); i++) arr[SHARP_LETTERS[i]] = 1;
    } else if (accCount < 0) {
      for (let i = 0; i < Math.min(6, -accCount); i++) arr[FLAT_LETTERS[i]] = -1;
    }
    return arr;
  }

  function noteToMidi(letter, acc, oct) {
    let l = letter;
    let a = acc || "";
    if (l === "B" && !a) a = "b";
    const base = STEP_TO_SEMI[LETTER_STEP[l]] + (a === "#" ? 1 : a === "b" ? -1 : 0);
    return (oct + 1) * 12 + base;
  }

  // Convert MIDI to diatonic staff step (relE4) & sounding alteration (-1,0,+1) respecting key signature
  function midiToDiatonic(midi, accCount) {
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    const keyAlts = getKeyDefaultAlterations(accCount);

    // 1. Prefer a diatonic letter whose key-signature alteration matches this pitch class!
    for (let st = 0; st < 7; st++) {
      const kSemi = ((STEP_TO_SEMI[st] + keyAlts[st]) % 12 + 12) % 12;
      if (kSemi === pc) {
        // Handle Cb/E#/B# octave wrap carefully
        let adjOct = oct;
        if (st === 0 && keyAlts[st] === -1 && pc === 11) adjOct = oct + 1;
        if (st === 6 && keyAlts[st] === 1 && pc === 0) adjOct = oct - 1;
        const absStep = adjOct * 7 + st;
        return { stepInOct: st, oct: adjOct, relE4: absStep - 30, alt: keyAlts[st] };
      }
    }

    // 2. Otherwise use chromatic spelling matching sharp vs flat bias of the key
    const preferFlat = accCount < 0;
    const mapSharp = [[0,0],[0,1],[1,0],[1,1],[2,0],[3,0],[3,1],[4,0],[4,1],[5,0],[6,-1],[6,0]];
    const mapFlat  = [[0,0],[1,-1],[1,0],[2,-1],[2,0],[3,0],[4,-1],[4,0],[5,-1],[5,0],[6,-1],[6,0]];
    const [st, alt] = (preferFlat ? mapFlat : mapSharp)[pc];
    const absStep = oct * 7 + st;
    return { stepInOct: st, oct, relE4: absStep - 30, alt };
  }

  // Parse legacy ABC string into structured items array (used for migration / .md import)
  function parseAbcToItems(abcStr) {
    const raw = (abcStr || "").trim();
    if (!raw) return [];
    const tokenRe = /"([^"]+)"|\|\:|:\||\|+|[^\s\|"]+/g;
    const items = [];
    let pendingChord = "";
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
      const tok = m[0];
      if (m[1] !== undefined) {
        pendingChord = m[1].trim();
      } else if (tok === "|:") {
        items.push({ kind: "bar", barType: "|:" });
      } else if (tok === ":|") {
        items.push({ kind: "bar", barType: ":|" });
      } else if (/^\|+$/.test(tok)) {
        items.push({ kind: "bar", barType: "|" });
      } else if (/^r(?:\/(\d+)(\.?))?$/i.test(tok)) {
        const rm = tok.match(/^r(?:\/(\d+)(\.?))?$/i);
        items.push({ kind: "rest", dur: parseInt(rm[1] || "8", 10), dotted: !!rm[2], chord: pendingChord });
        pendingChord = "";
      } else {
        const nm = tok.match(/^([A-H])([#b]?)(\d)?(?:\/(\d+)(\.?))?$/);
        if (nm) {
          const midi = noteToMidi(nm[1], nm[2], nm[3] ? parseInt(nm[3], 10) : 4);
          items.push({ kind: "note", midi, dur: parseInt(nm[4] || "8", 10), dotted: !!nm[5], chord: pendingChord });
          pendingChord = "";
        }
      }
    }
    return items;
  }

  // Serialize structured items back to clean text string for .md export
  function serializeItemsToAbc(items, transposeSemis = 0, transposeChordFn = null, keyStr = "C") {
    const info = getKeyInfo(transposeKeyName(keyStr, transposeSemis));
    const prefFlat = info.acc < 0;
    const out = [];
    (items || []).forEach(it => {
      if (it.kind === "bar") {
        out.push(it.barType || "|");
        return;
      }
      if (it.chord) {
        const ch = transposeChordFn ? transposeChordFn(it.chord, transposeSemis, prefFlat) : it.chord;
        out.push(`"${ch}"`);
      }
      const dot = it.dotted ? "." : "";
      if (it.kind === "rest") {
        out.push(`r/${it.dur || 8}${dot}`);
      } else if (it.kind === "note") {
        const d = midiToDiatonic(it.midi + transposeSemis, info.acc);
        let l = STEP_TO_LETTER[d.stepInOct];
        let a = d.alt === 1 ? "#" : d.alt === -1 ? "b" : "";
        if (l === "H" && a === "b") { l = "B"; a = ""; }
        out.push(`${l}${a}${d.oct}/${it.dur || 8}${dot}`);
      }
    });
    return out.join(" ");
  }


  function midiToEuNoteName(midi, keyStr = "C") {
    const info = getKeyInfo(keyStr);
    const d = midiToDiatonic(midi, info.acc);
    let l = STEP_TO_LETTER[d.stepInOct];
    let a = d.alt === 1 ? "#" : d.alt === -1 ? "b" : "";
    if (l === "H" && a === "b") { l = "B"; a = ""; }
    if (l === "C" && a === "b") { l = "H"; a = ""; }
    if (l === "F" && a === "b") { l = "E"; a = ""; }
    if (l === "E" && a === "#") { l = "F"; a = ""; }
    if (l === "H" && a === "#") { l = "C"; a = ""; }
    return l + a;
  }

  function escXml(s) {
    return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

  // Group flat items array into measures (preserving each item's global index for clicking/editing!)
  function splitIntoMeasures(items) {
    const measures = [{ items: [], repStart: false, repEnd: false, endBarIdx: -1 }];
    (items || []).forEach((it, gIdx) => {
      if (it.kind === "bar") {
        const bt = it.barType || "|";
        if (bt === "|:") {
          if (measures[measures.length - 1].items.length > 0) {
            measures.push({ items: [], repStart: true, repEnd: false, startBarIdx: gIdx, endBarIdx: -1 });
          } else {
            measures[measures.length - 1].repStart = true;
            measures[measures.length - 1].startBarIdx = gIdx;
          }
        } else if (bt === ":|") {
          measures[measures.length - 1].repEnd = true;
          measures[measures.length - 1].endBarIdx = gIdx;
          measures.push({ items: [], repStart: false, repEnd: false, endBarIdx: -1 });
        } else {
          measures[measures.length - 1].endBarIdx = gIdx;
          measures.push({ items: [], repStart: false, repEnd: false, endBarIdx: -1 });
        }
      } else {
        measures[measures.length - 1].items.push({ ...it, gIdx });
      }
    });
    return measures.filter(m => m.items.length > 0 || m.repStart || m.repEnd);
  }

  // Render crisp vector SVG staff with Key Signature, selectable notes/rests, chords, and playback highlight
  function renderSVG(blk, opts = {}) {
    const items = Array.isArray(blk.items) ? blk.items : parseAbcToItems(blk.abc || "");
    const semis = opts.transposeSemis || 0;
    const baseKey = blk.key || opts.songKey || "C";
    const effKey = transposeKeyName(baseKey, semis);
    const keyInfo = getKeyInfo(effKey);
    const prefFlat = keyInfo.acc < 0;
    const meter = blk.meter || opts.meter || "4/4";
    const showChords = opts.showChords !== false;
    const interactive = !!opts.interactive;
    const selectedIdx = typeof opts.selectedIdx === "number" ? opts.selectedIdx : -1;
    const playingIdx = typeof opts.playingIdx === "number" ? opts.playingIdx : -1;
    const blkId = blk.id;
    const transposeChordFn = opts.transposeChordFn || ((c) => c);

    const measures = splitIntoMeasures(items);
    const displayMeasures = measures.length ? measures : [{ items: [], repStart: false, repEnd: false, endBarIdx: -1 }];

    const barsPerLine = 4;
    const systems = [];
    for (let i = 0; i < displayMeasures.length; i += barsPerLine) {
      systems.push(displayMeasures.slice(i, i + barsPerLine));
    }

    const W = 860;
    const lineGap = 10; // half-step = 5px
    const sysH = 132;
    const totalH = systems.length * sysH + 16;
    const accCount = Math.abs(keyInfo.acc);
    const keySigWidth = accCount * 10 + (accCount > 0 ? 6 : 0);

    let svg = `<svg viewBox="0 0 ${W} ${totalH}" width="100%" style="max-width:${W}px;display:block;margin:0 auto;" xmlns="http://www.w3.org/2000/svg">`;

    systems.forEach((sys, sIdx) => {
      const topY = sIdx * sysH + 50; // F5 line
      const botY = topY + 4 * lineGap; // E4 line
      const leftX = 14;
      const rightX = W - 14;

      // 5 staff lines
      for (let l = 0; l < 5; l++) {
        const y = topY + l * lineGap;
        svg += `<line x1="${leftX}" y1="${y}" x2="${rightX}" y2="${y}" stroke="var(--staff-stroke)" stroke-width="1"/>`;
      }
      svg += `<line x1="${leftX}" y1="${topY}" x2="${leftX}" y2="${botY}" stroke="var(--staff-ink)" stroke-width="1.8"/>`;

      // Treble clef
      svg += `<text x="${leftX + 5}" y="${botY - 1}" font-size="48" font-family="serif" fill="var(--staff-ink)">𝄞</text>`;

      let cursorX = leftX + 46;

      // Key signature sharps or flats right after treble clef
      if (keyInfo.acc > 0) {
        for (let k = 0; k < keyInfo.acc; k++) {
          const sy = botY - SHARP_STEPS_E4[k] * (lineGap / 2);
          svg += `<text x="${cursorX + k * 10}" y="${sy + 5}" font-size="16" font-family="serif" fill="var(--staff-ink)">♯</text>`;
        }
        cursorX += keySigWidth;
      } else if (keyInfo.acc < 0) {
        for (let k = 0; k < -keyInfo.acc; k++) {
          const sy = botY - FLAT_STEPS_E4[k] * (lineGap / 2);
          svg += `<text x="${cursorX + k * 10}" y="${sy + 5}" font-size="17" font-family="serif" fill="var(--staff-ink)">♭</text>`;
        }
        cursorX += keySigWidth;
      }

      // Time signature on first system
      if (sIdx === 0 && meter && meter.includes("/")) {
        const [num, den] = meter.split("/");
        svg += `<text x="${cursorX + 2}" y="${topY + 17}" font-size="18" font-weight="800" font-family="serif" fill="var(--staff-ink)">${escXml(num)}</text>`;
        svg += `<text x="${cursorX + 2}" y="${topY + 35}" font-size="18" font-weight="800" font-family="serif" fill="var(--staff-ink)">${escXml(den)}</text>`;
        cursorX += 26;
      }

      const availW = rightX - cursorX;
      const weights = sys.map(ms => Math.max(3, ms.items.length + 0.5));
      const totalW = weights.reduce((a, b) => a + b, 0);
      let mx = cursorX;

      sys.forEach((ms, mIdx) => {
        const bw = (weights[mIdx] / totalW) * availW;
        if (ms.repStart) {
          svg += `<line x1="${mx + 2}" y1="${topY}" x2="${mx + 2}" y2="${botY}" stroke="var(--staff-ink)" stroke-width="3.2"/>`;
          svg += `<line x1="${mx + 7}" y1="${topY}" x2="${mx + 7}" y2="${botY}" stroke="var(--staff-ink)" stroke-width="1.2"/>`;
          svg += `<circle cx="${mx + 12}" cy="${topY + 1.5 * lineGap}" r="2.2" fill="var(--staff-ink)"/>`;
          svg += `<circle cx="${mx + 12}" cy="${topY + 2.5 * lineGap}" r="2.2" fill="var(--staff-ink)"/>`;
        }

        const padL = ms.repStart ? 25 : 18;
        const padR = ms.repEnd ? 24 : 14;
        const innerW = Math.max(40, bw - padL - padR);
        const stepX = innerW / Math.max(1, ms.items.length);

        // Track active measure accidentals per diatonic pitch (relE4) so we only draw accidental when needed!
        const defaultAlts = getKeyDefaultAlterations(keyInfo.acc);
        const measureAltState = new Map();

        ms.items.forEach((it, idx) => {
          const nx = mx + padL + idx * stepX + stepX * 0.42;
          const isSel = interactive && (it.gIdx === selectedIdx);
          const isPlay = (it.gIdx === playingIdx);
          const ink = isPlay ? "#0ea5e9" : isSel ? "#da3039" : "var(--staff-ink)";

          const clickAttr = interactive ? `onclick="onNotationItemClick(event,'${blkId}',${it.gIdx})" style="cursor:pointer;"` : "";
          svg += `<g ${clickAttr}>`;

          // Selection highlight halo
          if (isSel || isPlay) {
            svg += `<rect x="${nx - 15}" y="${topY - 14}" width="30" height="${4 * lineGap + 30}" rx="6" fill="${isPlay ? 'rgba(14,165,233,0.16)' : 'rgba(218,48,57,0.14)'}" stroke="${isPlay ? '#0ea5e9' : '#da3039'}" stroke-width="1.2" stroke-dasharray="${isPlay ? '' : '3 2'}"/>`;
          } else if (interactive) {
            // Invisible generous hit target for easy clicking
            svg += `<rect x="${nx - 14}" y="${topY - 12}" width="28" height="${4 * lineGap + 26}" fill="transparent"/>`;
          }

          // Chord above staff
          if (showChords && it.chord) {
            const dispChord = transposeChordFn(it.chord, semis, prefFlat);
            svg += `<text x="${nx - 6}" y="${topY - 21}" font-size="14" font-weight="800" font-family="monospace" fill="var(--accent)">${escXml(dispChord)}</text>`;
          }

          if (it.kind === "rest") {
            const rY = topY + 2 * lineGap;
            if (it.dur === 1) {
              // Whole rest hangs from 4th line (D5)
              svg += `<rect x="${nx - 6}" y="${topY + lineGap}" width="12" height="5" fill="${ink}"/>`;
            } else if (it.dur === 2) {
              // Half rest sits on 3rd line (H4)
              svg += `<rect x="${nx - 6}" y="${topY + 2 * lineGap - 5}" width="12" height="5" fill="${ink}"/>`;
            } else if (it.dur === 4) {
              svg += `<text x="${nx - 5}" y="${rY + 10}" font-size="26" font-family="serif" fill="${ink}">𝄽</text>`;
            } else if (it.dur === 8) {
              svg += `<text x="${nx - 5}" y="${rY + 8}" font-size="24" font-family="serif" fill="${ink}">𝄾</text>`;
            } else {
              svg += `<text x="${nx - 5}" y="${rY + 9}" font-size="24" font-family="serif" fill="${ink}">𝄿</text>`;
            }
            if (it.dotted) {
              const dotRx = it.dur <= 2 ? nx + 11 : nx + 10;
              const dotRy = it.dur === 1 ? topY + lineGap + 4 : it.dur === 2 ? topY + 2 * lineGap - 4 : rY - 3;
              svg += `<circle cx="${dotRx}" cy="${dotRy}" r="2.3" fill="${ink}"/>`;
            }
            svg += `</g>`;
            return;
          }

          const d = midiToDiatonic(it.midi + semis, keyInfo.acc);
          const ny = botY - d.relE4 * (lineGap / 2);

          // Ledger lines
          if (d.relE4 < 0) {
            for (let st = -2; st >= d.relE4; st -= 2) {
              const ly = botY - st * (lineGap / 2);
              svg += `<line x1="${nx - 10}" y1="${ly}" x2="${nx + 10}" y2="${ly}" stroke="var(--staff-stroke)" stroke-width="1.1"/>`;
            }
          } else if (d.relE4 > 8) {
            for (let st = 10; st <= d.relE4; st += 2) {
              const ly = botY - st * (lineGap / 2);
              svg += `<line x1="${nx - 10}" y1="${ly}" x2="${nx + 10}" y2="${ly}" stroke="var(--staff-stroke)" stroke-width="1.1"/>`;
            }
          }

          // Determine if accidental glyph is required in this measure relative to key signature
          const prevAlt = measureAltState.has(d.relE4) ? measureAltState.get(d.relE4) : defaultAlts[d.stepInOct];
          if (d.alt !== prevAlt) {
            const sym = d.alt === 1 ? "♯" : d.alt === -1 ? "♭" : "♮";
            svg += `<text x="${nx - 17}" y="${ny + 5}" font-size="15.5" font-family="serif" fill="${ink}">${sym}</text>`;
            measureAltState.set(d.relE4, d.alt);
          }

          // Notehead
          const filled = (it.dur || 8) >= 4;
          svg += `<ellipse cx="${nx}" cy="${ny}" rx="5.8" ry="4.2" transform="rotate(-18 ${nx} ${ny})" fill="${filled ? ink : 'var(--staff-bg)'}" stroke="${ink}" stroke-width="1.7"/>`;
          if (it.dotted) {
            const dotY = (d.relE4 % 2 === 0) ? ny - 3 : ny;
            svg += `<circle cx="${nx + 10}" cy="${dotY}" r="2.1" fill="${ink}"/>`;
          }

          // Stem & Flag
          if ((it.dur || 8) >= 2) {
            const stemUp = d.relE4 < 4;
            const sx = stemUp ? nx + 5.2 : nx - 5.2;
            const sy2 = stemUp ? ny - 30 : ny + 30;
            svg += `<line x1="${sx}" y1="${ny}" x2="${sx}" y2="${sy2}" stroke="${ink}" stroke-width="1.5"/>`;
            if ((it.dur || 8) >= 8) {
              const dir = stemUp ? 1 : -1;
              svg += `<path d="M ${sx} ${sy2} Q ${sx + 9} ${sy2 + 6 * dir} ${sx + 6} ${sy2 + 17 * dir}" fill="none" stroke="${ink}" stroke-width="1.8"/>`;
              if ((it.dur || 8) >= 16) {
                svg += `<path d="M ${sx} ${sy2 + 6 * dir} Q ${sx + 9} ${sy2 + 12 * dir} ${sx + 6} ${sy2 + 23 * dir}" fill="none" stroke="${ink}" stroke-width="1.8"/>`;
              }
            }
          }
          svg += `</g>`;
        });

        // Empty-staff hint
        if (displayMeasures.length === 1 && ms.items.length === 0) {
          svg += `<text x="${mx + bw / 2}" y="${topY + 2 * lineGap + 4}" text-anchor="middle" font-size="12.5" fill="var(--text-muted)">Kliknite note C–H ili Pauza ispod za unos (bez ograničenja broja doba u taktu)</text>`;
        }

        const barEndX = mx + bw;
        const barClick = (interactive && ms.endBarIdx >= 0) ? `onclick="onNotationItemClick(event,'${blkId}',${ms.endBarIdx})" style="cursor:pointer;"` : "";
        const barInk = (interactive && ms.endBarIdx >= 0 && ms.endBarIdx === selectedIdx) ? "#da3039" : "var(--staff-ink)";
        if (ms.repEnd) {
          svg += `<g ${barClick}><rect x="${barEndX - 16}" y="${topY - 4}" width="20" height="${4 * lineGap + 8}" fill="transparent"/>`;
          svg += `<circle cx="${barEndX - 12}" cy="${topY + 1.5 * lineGap}" r="2.2" fill="${barInk}"/>`;
          svg += `<circle cx="${barEndX - 12}" cy="${topY + 2.5 * lineGap}" r="2.2" fill="${barInk}"/>`;
          svg += `<line x1="${barEndX - 7}" y1="${topY}" x2="${barEndX - 7}" y2="${botY}" stroke="${barInk}" stroke-width="1.2"/>`;
          svg += `<line x1="${barEndX - 2}" y1="${topY}" x2="${barEndX - 2}" y2="${botY}" stroke="${barInk}" stroke-width="3.2"/></g>`;
        } else {
          const isFinal = (sIdx === systems.length - 1 && mIdx === sys.length - 1);
          if (isFinal) {
            svg += `<line x1="${barEndX - 5}" y1="${topY}" x2="${barEndX - 5}" y2="${botY}" stroke="var(--staff-ink)" stroke-width="1.2"/>`;
            svg += `<line x1="${barEndX}" y1="${topY}" x2="${barEndX}" y2="${botY}" stroke="var(--staff-ink)" stroke-width="3.2"/>`;
          } else {
            svg += `<g ${barClick}><rect x="${barEndX - 7}" y="${topY - 4}" width="14" height="${4 * lineGap + 8}" fill="transparent"/>`;
            svg += `<line x1="${barEndX}" y1="${topY}" x2="${barEndX}" y2="${botY}" stroke="${barInk}" stroke-width="${barInk === '#da3039' ? 2.6 : 1.3}"/></g>`;
          }
        }
        mx += bw;
      });
    });

    svg += `</svg>`;
    return svg;
  }

  return {
    ALL_KEYS,
    KEY_SIGS,
    getKeyInfo,
    transposeKeyName,
    noteToMidi,
    parseAbcToItems,
    serializeItemsToAbc,
    midiToEuNoteName,
    splitIntoMeasures,
    renderSVG
  };
})();
