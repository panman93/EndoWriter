/*
 * EndoWriter engine: turns dictated endoscopy findings into a structured
 * report and SUGGESTED billing codes. Runs fully offline (no network calls).
 *
 * All codes are suggestions for physician/coder review. Code tables were
 * checked against 2026 references (CMS, ASGE/vendor 2026 reimbursement sheets),
 * but payer rules vary; verify before submitting a claim.
 *
 * Works in the browser (window.EndoWriter) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- helpers
  const WORD_NUM = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, a: 1, an: 1,
    single: 1, several: 3, multiple: 2, few: 2, couple: 2,
  };

  function normalizeNumbers(t) {
    // "twenty five" -> "25", "six" -> "6"
    t = t.replace(/\b(twenty|thirty|forty|fifty)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/gi,
      (m, a, b) => String(WORD_NUM[a.toLowerCase()] + WORD_NUM[b.toLowerCase()]));
    t = t.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\b/gi,
      (m) => String(WORD_NUM[m.toLowerCase()]));
    t = t.replace(/(\d+)\s*point\s*(\d+)/gi, '$1.$2');
    return t;
  }

  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function plural(n, one, many) { return n === 1 ? one : (many || one + 's'); }
  function uniqBy(arr, key) {
    const seen = new Set();
    return arr.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // --------------------------------------------------------------- anatomy
  // Ordered: more specific patterns first.
  const SITES = [
    { re: /terminal ileum|\bTI\b/i, organ: 'colon', name: 'terminal ileum', d12: null },
    { re: /ileocecal valve|\bICV\b/i, organ: 'colon', name: 'ileocecal valve', d12: 'D12.0' },
    { re: /appendiceal orifice/i, organ: 'colon', name: 'appendiceal orifice', d12: 'D12.0' },
    { re: /cecum|cecal/i, organ: 'colon', name: 'cecum', d12: 'D12.0' },
    { re: /ascending/i, organ: 'colon', name: 'ascending colon', d12: 'D12.2' },
    { re: /hepatic flexure/i, organ: 'colon', name: 'hepatic flexure', d12: 'D12.3' },
    { re: /transverse/i, organ: 'colon', name: 'transverse colon', d12: 'D12.3' },
    { re: /splenic flexure/i, organ: 'colon', name: 'splenic flexure', d12: 'D12.3' },
    { re: /descending/i, organ: 'colon', name: 'descending colon', d12: 'D12.4' },
    { re: /recto-?sigmoid/i, organ: 'colon', name: 'rectosigmoid junction', d12: 'D12.7' },
    { re: /sigmoid/i, organ: 'colon', name: 'sigmoid colon', d12: 'D12.5' },
    { re: /rectum|rectal/i, organ: 'rectum', name: 'rectum', d12: 'D12.8' },
    { re: /\banal|anus|perianal/i, organ: 'rectum', name: 'anal canal', d12: null },
    { re: /right colon/i, organ: 'colon', name: 'right colon', d12: 'D12.2' },
    { re: /left colon/i, organ: 'colon', name: 'left colon', d12: 'D12.4' },
    { re: /\bcolon\b/i, organ: 'colon', name: 'colon', d12: 'D12.6' },

    { re: /(GE|gastro-?esophageal) junction|\bGEJ\b|z[- ]line/i, organ: 'esophagus', name: 'gastroesophageal junction' },
    { re: /(upper|proximal) (third of the )?esophag/i, organ: 'esophagus', name: 'upper esophagus' },
    { re: /(middle|mid) (third of the )?esophag/i, organ: 'esophagus', name: 'middle esophagus' },
    { re: /(lower|distal) (third of the )?esophag/i, organ: 'esophagus', name: 'lower esophagus' },
    { re: /esophag/i, organ: 'esophagus', name: 'esophagus' },
    { re: /cardia/i, organ: 'stomach', name: 'gastric cardia' },
    { re: /fundus|fundic/i, organ: 'stomach', name: 'gastric fundus' },
    { re: /incisura/i, organ: 'stomach', name: 'incisura' },
    { re: /antrum|antral/i, organ: 'stomach', name: 'gastric antrum' },
    { re: /pylorus|pyloric|prepyloric/i, organ: 'stomach', name: 'pylorus' },
    { re: /(gastric )?body|corpus/i, organ: 'stomach', name: 'gastric body' },
    { re: /stomach|gastric/i, organ: 'stomach', name: 'stomach' },
    { re: /(duodenal )?bulb/i, organ: 'duodenum', name: 'duodenal bulb' },
    { re: /(second|2nd|2) (part|portion) of the duodenum|\bD2\b|post-?bulbar/i, organ: 'duodenum', name: 'second portion of the duodenum' },
    { re: /duoden/i, organ: 'duodenum', name: 'duodenum' },
  ];

  // Every colon segment named in a phrase (for findings that span several segments)
  const SEG_RE = [
    ['CECUM', /cecum|cecal|appendiceal orifice|ileocecal valve|\bICV\b/i],
    ['ASCENDING', /ascending|right colon|right[- ]sided/i],
    ['TRANSVERSE', /transverse|hepatic flexure|splenic flexure/i],
    ['DESCENDING', /descending|left colon|left[- ]sided/i],
    ['SIGMOID', /sigmoid|left colon|left[- ]sided/i],
    ['RECTUM', /rectum|rectal|\banal\b|anus|perianal|hemorrhoid/i],
  ];
  const SEG_NAME = { CECUM: 'cecum', ASCENDING: 'ascending colon', TRANSVERSE: 'transverse colon', DESCENDING: 'descending colon', SIGMOID: 'sigmoid colon', RECTUM: 'rectum' };
  function colonSegs(t) { return SEG_RE.filter(([, re]) => re.test(t)).map(([k]) => k); }
  function upperOrgans(t) {
    const o = [];
    if (/esophag|z[- ]?line|GE junction|gastro-?esophageal|\bGEJ\b|barrett/i.test(t)) o.push('ESOPHAGUS');
    if (/stomach|gastric|antrum|antral|body|corpus|incisura|pylor|prepyloric/i.test(t)) o.push('STOMACH');
    if (/duoden|bulb|\bD2\b|ampulla|papilla/i.test(t)) o.push('DUODENUM');
    return o;
  }
  function listNames(arr) { return arr.length < 2 ? (arr[0] || '') : arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1]; }

  function findSite(t) {
    for (const s of SITES) if (s.re.test(t)) return s;
    return null;
  }

  function sizeMm(t) {
    const m = t.match(/(\d+(?:\.\d+)?)\s*(?:(?:-|to)\s*(\d+(?:\.\d+)?)\s*)?(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?)\b/i);
    if (!m) return null;
    const mult = /^c/i.test(m[3]) ? 10 : 1;
    const lo = parseFloat(m[1]) * mult;
    const hi = m[2] ? parseFloat(m[2]) * mult : null;
    return { lo, hi, max: hi || lo, unit: mult === 10 ? 'cm' : 'mm', raw: m[0] };
  }

  function fmtSize(s) {
    if (!s) return '';
    if (s.unit === 'cm') return s.hi ? `${s.lo / 10} to ${s.hi / 10} cm` : `${s.lo / 10} cm`;
    return s.hi ? `${s.lo} to ${s.hi} mm` : `${s.lo} mm`;
  }

  function countOf(t, noun) {
    const re = new RegExp('(\\d+)\\s+(?:\\w+\\s+){0,3}' + noun, 'i');
    const m = t.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      // ignore if that number was actually a size (e.g. "6 mm polyp")
      const after = t.slice(t.indexOf(m[0]) + m[1].length).trim();
      if (!/^(mm|millimet|cm|centimet)/i.test(after)) return n;
    }
    return 1;
  }

  // ---------------------------------------------------------- interventions
  function detectInterventions(t) {
    const iv = [];
    const has = (re) => re.test(t);
    const bleeding = has(/bleed|hemosta|oozing|spurting|visible vessel/i);

    if (has(/\bEMR\b|endoscopic mucosal resection|lift(ed|ing)? (and|with|then) (snare|resect)|underwater (EMR|resection)/i))
      iv.push({ kind: 'emr', label: 'endoscopic mucosal resection' });
    else if (has(/hot snare/i)) iv.push({ kind: 'snare', label: 'hot snare' });
    else if (has(/cold snare/i)) iv.push({ kind: 'snare', label: 'cold snare' });
    else if (has(/snare/i)) iv.push({ kind: 'snare', label: 'snare' });

    if (has(/hot (biopsy )?forceps/i)) iv.push({ kind: 'hotForceps', label: 'hot biopsy forceps' });
    else if (has(/cold (biopsy )?forceps|biops(y|ied|ies)|forceps/i))
      iv.push({ kind: 'biopsy', label: has(/cold (biopsy )?forceps/i) ? 'cold forceps' : 'cold forceps biopsy' });

    if (has(/tattoo|india ink|spot ex|\bspot\b|carbon (particle|ink)/i))
      iv.push({ kind: 'tattoo', label: 'submucosal tattoo injection' });

    if (has(/clip/i)) {
      const m = t.match(/(\d+)\s+(?:\w+\s+){0,2}clips?/i);
      const n = m ? parseInt(m[1], 10) : 1;
      iv.push({ kind: bleeding ? 'bleedControl' : 'clipProphylactic', label: `${n} ${plural(n, 'hemostatic clip')}`, n });
    }
    if (bleeding && has(/epinephrine|bipolar|gold probe|heater probe|coag|hemospray|hemostatic powder/i) && !iv.some((x) => x.kind === 'bleedControl'))
      iv.push({ kind: 'bleedControl', label: 'hemostasis' });
    if (!bleeding && has(/(submucosal )?(lift|injection|injected)/i) && !iv.some((x) => x.kind === 'emr' || x.kind === 'tattoo'))
      iv.push({ kind: 'injection', label: 'submucosal injection' });

    if (has(/band(ed|ing|s)?\b|band ligation|ligated/i)) {
      const m = t.match(/(\d+)\s+bands?/i);
      iv.push({ kind: 'banding', label: m ? `${m[1]} bands placed` : 'band ligation', n: m ? +m[1] : null });
    }
    if (has(/sclerotherap/i)) iv.push({ kind: 'sclero', label: 'sclerotherapy' });
    if (has(/\bAPC\b|argon plasma|ablat|radiofrequency|\bRFA\b/i)) iv.push({ kind: 'ablation', label: has(/radiofrequency|\bRFA\b/i) ? 'radiofrequency ablation' : 'argon plasma coagulation' });

    if (has(/dilat/i)) {
      const sz = sizeMm(t);
      if (has(/savary|guide ?wire|wire[- ]guided|over (a|the) wire/i)) iv.push({ kind: 'dilWire', label: `Savary (wire-guided) dilation${sz ? ' to ' + fmtSize(sz) : ''}`, size: sz });
      else if (has(/maloney|bougie/i)) iv.push({ kind: 'dilBougie', label: `Maloney bougie dilation${sz ? ' to ' + fmtSize(sz) : ''}`, size: sz });
      else iv.push({ kind: 'dilBalloon', label: `balloon dilation${sz ? ' to ' + fmtSize(sz) : ''}`, size: sz });
    }
    if (has(/foreign body|food (bolus|impaction)|impaction/i) && has(/remov|retriev|extract|push/i))
      iv.push({ kind: 'foreignBody', label: 'foreign body removal' });

    return iv;
  }

  function retrievalText(t) {
    if (/not retrieved|unable to retrieve|was lost|could not be retrieved/i.test(t)) return 'Not retrieved.';
    if (/retriev|sent (to|for) path|to path/i.test(t)) return 'Resection and retrieval complete.';
    return '';
  }

  // ---------------------------------------------------------- finding rules
  // Each rule: test(t) -> bool, build(t, site) -> finding
  const RULES = [
    {
      id: 'foreignBody', test: (t) => /foreign body|food (bolus|impaction)/i.test(t),
      build: (t, s) => ({ title: `Food bolus / foreign body in the ${s ? s.name : 'esophagus'}`, icd: [{ code: 'T18.108A', desc: 'Unspecified foreign body in esophagus causing other injury, initial encounter (choose T18.1xx subcode)' }] }),
    },
    {
      id: 'polyp', test: (t) => /polyp|adenoma|polypoid/i.test(t) && !/no polyps?/i.test(t),
      build: (t, s) => {
        const n = countOf(t, 'polyps?');
        const sz = sizeMm(t);
        const morph = (t.match(/\b(sessile|pedunculated|semi-?pedunculated|flat|subpedunculated|depressed)\b/i) || [])[1];
        const paris = (t.match(/paris\s*(?:class(?:ification)?\s*)?(0\s*-?\s*I[spa]*|0\s*-?\s*II\s*[abc]?|0\s*-?\s*III)/i) || [])[1];
        const sizePart = sz ? `${fmtSize(sz)} ` : '';
        const where = s ? ` in the ${s.name}` : '';
        const NW = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
        const title = `${n > 1 ? (NW[n] || n) + ' ' : ''}${sizePart}${morph ? morph.toLowerCase() + ' ' : ''}${plural(n, 'polyp')}${where}`;
        const organ = s ? s.organ : 'colon';
        let icd;
        if (organ === 'stomach' || organ === 'duodenum') icd = [{ code: 'K31.7', desc: 'Polyp of stomach and duodenum' }];
        else if (organ === 'esophagus') icd = [{ code: 'K22.81', desc: 'Esophageal polyp' }];
        else if (organ === 'rectum') icd = [{ code: 'K62.1', desc: 'Rectal polyp', alt: 'D12.8 if adenoma on pathology' }];
        else icd = [{ code: 'K63.5', desc: 'Polyp of colon', alt: s && s.d12 ? `${s.d12} (benign neoplasm, ${s.name}) if adenoma on pathology` : 'D12.x if adenoma on pathology' }];
        return { title: cap(title), paris, size: sz, polyp: true, polypCount: n, icd };
      },
    },
    {
      id: 'mass', test: (t) => /\bmass\b|tumou?r|malignan|fungating|infiltrativ|ulcerated lesion/i.test(t),
      build: (t, s) => {
        const sz = sizeMm(t);
        const circ = (t.match(/(\d+)\s*(%|percent)/i) || [])[1];
        const obstr = /obstruct|unable to traverse|could not (be )?traverse/i.test(t);
        let title = `${sz ? fmtSize(sz) + ' ' : ''}${/fungating/i.test(t) ? 'fungating ' : ''}${/ulcerat/i.test(t) ? 'ulcerated ' : ''}mass in the ${s ? s.name : 'lumen'}`;
        if (circ) title += `, involving approximately ${circ}% of the circumference`;
        if (obstr) title += ', partially obstructing';
        return { title: cap(title), mass: true, icd: [{ code: '(after pathology)', desc: 'Code the mass after pathology returns (e.g., C18.x / C20 / C15.x / C16.x or D37.x). Until then, code the indication.' }] };
      },
    },
    {
      id: 'barrett', test: (t) => /barrett/i.test(t),
      build: (t) => {
        const c = (t.match(/\bC\s*(\d+)/i) || [])[1];
        const m = (t.match(/\bM\s*(\d+)/i) || [])[1];
        let title = 'Salmon-colored mucosa suspicious for Barrett\'s esophagus';
        if (c !== undefined || m !== undefined) title += ` (Prague C${c || '0'}M${m || '?'})`;
        if (/nodul/i.test(t)) title += ' with a nodular area';
        let icd = [{ code: 'K22.70', desc: 'Barrett\'s esophagus without dysplasia (update after pathology: K22.710 LGD / K22.711 HGD / K22.719 dysplasia unspecified)' }];
        return { title, icd };
      },
    },
    {
      id: 'eoe', test: (t) => /eosinophil|\beoe\b|trachealiz|furrow|felin/i.test(t),
      build: (t, s) => {
        const feats = [];
        if (/ring|trachealiz|felin/i.test(t)) feats.push('rings');
        if (/furrow/i.test(t)) feats.push('linear furrows');
        if (/exudate|white plaque/i.test(t)) feats.push('white exudates');
        if (/edema|decreased vascular/i.test(t)) feats.push('edema');
        return { title: `Esophageal mucosal changes${feats.length ? ' (' + feats.join(', ') + ')' : ''} suggestive of eosinophilic esophagitis in the ${s ? s.name : 'esophagus'}`, icd: [{ code: 'K20.0', desc: 'Eosinophilic esophagitis (confirm on pathology)' }] };
      },
    },
    {
      id: 'candida', test: (t) => /candida|thrush|monilia/i.test(t),
      build: () => ({ title: 'White plaques consistent with Candida esophagitis', icd: [{ code: 'B37.81', desc: 'Candidal esophagitis' }] }),
    },
    {
      id: 'esophagitis', test: (t) => /esophagitis|\bLA (class|grade)|los angeles/i.test(t),
      build: (t) => {
        const g = (t.match(/(?:LA|los angeles)\s*(?:class|grade|classification)?\s*([A-D])\b/i) || [])[1];
        const bleed = /bleed/i.test(t);
        return { title: `${g ? 'LA Grade ' + g.toUpperCase() + ' ' : ''}reflux esophagitis${bleed ? ' with bleeding' : ''}`, icd: [{ code: bleed ? 'K21.01' : 'K21.00', desc: `Gastro-esophageal reflux disease with esophagitis, ${bleed ? 'with' : 'without'} bleeding` }] };
      },
    },
    {
      id: 'stricture', test: (t) => /stricture|schatzki|\bring\b|stenosis|web\b/i.test(t),
      build: (t, s) => {
        const sz = sizeMm(t);
        const kind = /schatzki|\bring\b/i.test(t) ? 'Schatzki ring' : /web/i.test(t) ? 'esophageal web' : 'benign-appearing stricture';
        const where = s ? ` at the ${s.name}` : '';
        const organ = s ? s.organ : 'esophagus';
        let icd;
        if (organ === 'esophagus') icd = [{ code: 'K22.2', desc: 'Esophageal obstruction (includes stricture, Schatzki ring)' }];
        else if (organ === 'colon' || organ === 'rectum') icd = [{ code: 'K56.699', desc: 'Other intestinal obstruction, unspecified as to partial vs complete (or K62.4 for rectal/anal stenosis)' }];
        else icd = [{ code: 'K31.1', desc: 'Adult hypertrophic pyloric stenosis / gastric outlet obstruction — confirm best code' }];
        return { title: cap(`${kind}${where}${sz && !/dilat/i.test(t) ? ', approximately ' + fmtSize(sz) : ''}`), icd };
      },
    },
    {
      id: 'varices', test: (t) => /varic/i.test(t),
      build: (t, s) => {
        const gastric = /gastric|fundal|GOV|IGV/i.test(t) || (s && s.organ === 'stomach');
        const size = (t.match(/\b(small|medium|large|grade \d)\b/i) || [])[1];
        const bleed = /bleed|stigmata|red wale|cherry red|nipple/i.test(t);
        const n = countOf(t, 'columns?');
        return {
          title: cap(`${size ? size.toLowerCase() + ' ' : ''}${gastric ? 'gastric' : 'esophageal'} varices${n > 1 ? ' (' + n + ' columns)' : ''}${bleed ? ' with stigmata of recent bleeding' : ''}`),
          icd: gastric ? [{ code: 'I86.4', desc: 'Gastric varices' }] : [{ code: bleed ? 'I85.01' : 'I85.00', desc: `Esophageal varices ${bleed ? 'with' : 'without'} bleeding (use I85.1x if secondary to cirrhosis/portal hypertension, coding the underlying cause first)` }],
        };
      },
    },
    {
      id: 'hiatal', test: (t) => /hiatal|hiatus|hernia/i.test(t),
      build: (t) => {
        const sz = sizeMm(t);
        return { title: `${sz ? fmtSize(sz) + ' ' : 'A '}${/paraesophageal/i.test(t) ? 'paraesophageal' : 'sliding'} hiatal hernia`, icd: [{ code: 'K44.9', desc: 'Diaphragmatic hernia without obstruction or gangrene' }] };
      },
    },
    {
      id: 'ulcer', test: (t) => /ulcer|erosion/i.test(t) && !/ulcerative colitis/i.test(t),
      build: (t, s) => {
        const n = countOf(t, '(ulcers?|erosions?)');
        const sz = sizeMm(t);
        const erosion = /erosion/i.test(t) && !/ulcer/i.test(t);
        const forrest = (t.match(/forrest\s*(?:class)?\s*(I{1,3}[abc]?|\d[abc]?)/i) || [])[1];
        const bleed = /bleed|visible vessel|clot|oozing|spurting/i.test(t);
        const clean = /clean[- ]?based/i.test(t);
        const organ = s ? s.organ : 'stomach';
        const noun = erosion ? plural(n, 'erosion') : plural(n, 'ulcer');
        let title = `${n > 1 ? n + ' ' : ''}${sz ? fmtSize(sz) + ' ' : ''}${clean ? 'clean-based ' : ''}${noun} in the ${s ? s.name : 'stomach'}`;
        if (forrest) title += ` (Forrest ${forrest.toUpperCase()})`;
        let icd;
        if (erosion) {
          if (organ === 'duodenum') icd = [{ code: 'K29.80', desc: 'Duodenitis without bleeding' }];
          else if (organ === 'esophagus') icd = [{ code: 'K20.90', desc: 'Esophagitis, unspecified, without bleeding' }];
          else icd = [{ code: bleed ? 'K29.71' : 'K29.70', desc: `Gastritis, unspecified, ${bleed ? 'with' : 'without'} bleeding (erosive)` }];
        } else if (organ === 'duodenum') icd = [{ code: bleed ? 'K26.4' : 'K26.9', desc: bleed ? 'Chronic or unspecified duodenal ulcer with hemorrhage' : 'Duodenal ulcer, unspecified, without hemorrhage or perforation' }];
        else if (organ === 'esophagus') icd = [{ code: bleed ? 'K22.11' : 'K22.10', desc: `Ulcer of esophagus ${bleed ? 'with' : 'without'} bleeding` }];
        else if (organ === 'colon' || organ === 'rectum') icd = [{ code: organ === 'rectum' ? 'K62.6' : 'K63.3', desc: organ === 'rectum' ? 'Ulcer of anus and rectum' : 'Ulcer of intestine' }];
        else icd = [{ code: bleed ? 'K25.4' : 'K25.9', desc: bleed ? 'Chronic or unspecified gastric ulcer with hemorrhage' : 'Gastric ulcer, unspecified, without hemorrhage or perforation' }];
        return { title: cap(title), icd };
      },
    },
    {
      id: 'avm', test: (t) => /angioectas|angiodysplas|\bAVM|arteriovenous|vascular ectasia|\bGAVE\b|watermelon/i.test(t),
      build: (t, s) => {
        const n = countOf(t, '(angioectasias?|AVMs?|angiodysplasias?)');
        const bleed = /bleed|oozing/i.test(t);
        const gave = /\bGAVE\b|watermelon/i.test(t);
        const organ = s ? s.organ : 'stomach';
        if (gave) return { title: 'Gastric antral vascular ectasia (GAVE)', icd: [{ code: bleed ? 'K31.811' : 'K31.819', desc: `Angiodysplasia of stomach and duodenum ${bleed ? 'with' : 'without'} bleeding` }] };
        const icd = (organ === 'colon' || organ === 'rectum')
          ? [{ code: bleed ? 'K55.21' : 'K55.20', desc: `Angiodysplasia of colon ${bleed ? 'with' : 'without'} hemorrhage` }]
          : [{ code: bleed ? 'K31.811' : 'K31.819', desc: `Angiodysplasia of stomach and duodenum ${bleed ? 'with' : 'without'} bleeding` }];
        return { title: cap(`${n > 1 ? n + ' ' : ''}${plural(n, 'angioectasia', 'angioectasias')} in the ${s ? s.name : 'stomach'}${bleed ? ', with active oozing' : ''}`), icd };
      },
    },
    {
      id: 'diverticulosis', test: (t) => /diverticul/i.test(t),
      build: (t, s) => {
        const sev = (t.match(/\b(mild|moderate|severe|extensive|scattered|few|many|pan)/i) || [])[1];
        const bleed = /bleed/i.test(t);
        const segs = colonSegs(t).filter((k) => k !== 'RECTUM' || /rectum|rectal/i.test(t));
        const where = /\bpan|throughout|entire|diffuse/i.test(t) ? ' throughout the colon'
          : segs.length > 1 ? ` in the ${listNames(segs.map((k) => SEG_NAME[k].replace(' colon', ''))).replace(/(ascending|transverse|descending|sigmoid)$/, '$1 colon')}`
          : s && s.name !== 'colon' ? ` in the ${s.name}` : ' in the colon';
        return { title: cap(`${sev && !/pan/i.test(sev) ? sev.toLowerCase() + ' ' : ''}diverticulosis${where}`), icd: [{ code: bleed ? 'K57.31' : 'K57.30', desc: `Diverticulosis of large intestine without perforation or abscess ${bleed ? 'with' : 'without'} bleeding` }] };
      },
    },
    {
      id: 'hemorrhoids', test: (t) => /hemorrhoid|haemorrhoid|piles/i.test(t),
      build: (t) => {
        const g = (t.match(/grade\s*(\d|I{1,3}V?|IV)/i) || [])[1];
        const roman = { I: 1, II: 2, III: 3, IV: 4 };
        const grade = g ? (roman[g.toUpperCase()] || parseInt(g, 10)) : null;
        const external = /external/i.test(t) && !/internal/i.test(t);
        const size = (t.match(/\b(small|medium|large)\b/i) || [])[1];
        let icd;
        if (external) icd = [{ code: 'K64.4', desc: 'Residual hemorrhoidal skin tags / external hemorrhoids NOS' }];
        else if (grade) icd = [{ code: `K64.${grade - 1}`, desc: ['First', 'Second', 'Third', 'Fourth'][grade - 1] + ' degree hemorrhoids' }];
        else icd = [{ code: 'K64.8', desc: 'Other hemorrhoids (internal, grade not stated) — dictate grade for a specific code' }];
        return { title: cap(`${size ? size.toLowerCase() + ' ' : ''}${external ? 'external' : (grade ? 'grade ' + grade + ' internal' : 'internal')} hemorrhoids`), icd };
      },
    },
    {
      id: 'colitis', test: (t) => /colitis|proctitis|ileitis|inflam|friab|loss of vascular/i.test(t) && !/no (signs of )?inflam/i.test(t),
      build: (t, s) => {
        const mayo = (t.match(/mayo\s*(?:score|subscore)?\s*(\d)/i) || [])[1];
        const ses = (t.match(/SES[- ]?CD\s*(?:of\s*)?(\d+)/i) || [])[1];
        const feats = [];
        if (/erythema/i.test(t)) feats.push('erythema');
        if (/friab/i.test(t)) feats.push('friability');
        if (/loss of vascular/i.test(t)) feats.push('loss of vascular pattern');
        if (/ulcer/i.test(t)) feats.push('ulcerations');
        const where = s ? ` in the ${s.name}` : '';
        let title = `${/ileitis/i.test(t) ? 'Ileitis' : /proctitis/i.test(t) ? 'Proctitis' : 'Inflamed mucosa'}${feats.length ? ' with ' + feats.join(', ') : ''}${where}`;
        if (mayo) title += ` (Mayo endoscopic subscore ${mayo})`;
        if (ses) title += ` (SES-CD ${ses})`;
        let icd = [{ code: 'K52.9', desc: 'Noninfective gastroenteritis and colitis, unspecified (refine after pathology; use K50.x/K51.x if known IBD)' }];
        if (/ulcerative colitis|\bUC\b/i.test(t)) icd = [{ code: 'K51.90', desc: 'Ulcerative colitis, unspecified, without complications (refine extent)' }];
        if (/crohn/i.test(t)) icd = [{ code: 'K50.90', desc: 'Crohn\'s disease, unspecified, without complications (refine location)' }];
        return { title, icd };
      },
    },
    {
      id: 'gastritis', test: (t) => /gastritis|erythema|erythematous|gastropathy|duodenitis|nodular/i.test(t),
      build: (t, s) => {
        const organ = s ? s.organ : 'stomach';
        const where = s ? ` in the ${s.name}` : '';
        const feats = (t.match(/\b(patchy|diffuse|mild|moderate|severe|nodular|erosive)\b/gi) || []).map((x) => x.toLowerCase());
        const desc = uniqBy(feats, (x) => x).join(' ');
        if (organ === 'duodenum') return { title: cap(`${desc ? desc + ' ' : ''}erythematous mucosa${where}`), icd: [{ code: 'K29.80', desc: 'Duodenitis without bleeding' }] };
        if (organ === 'esophagus') return { title: cap(`${desc ? desc + ' ' : ''}erythematous mucosa${where}`), icd: [{ code: 'K20.90', desc: 'Esophagitis, unspecified, without bleeding' }] };
        if (organ === 'colon' || organ === 'rectum') return { title: cap(`${desc ? desc + ' ' : ''}erythematous mucosa${where}`), icd: [{ code: 'K52.9', desc: 'Noninfective colitis, unspecified (refine after pathology)' }] };
        return { title: cap(`${desc ? desc + ' ' : ''}erythematous mucosa${where}`), icd: [{ code: 'K29.70', desc: 'Gastritis, unspecified, without bleeding (refine after pathology, e.g., K29.50 chronic, H. pylori B96.81)' }] };
      },
    },
    {
      id: 'celiac', test: (t) => /scallop|villous atrophy|mosaic|loss of (duodenal )?folds/i.test(t),
      build: (t, s) => ({ title: `Scalloping / mosaic pattern of the ${s ? s.name : 'duodenal'} mucosa`, icd: [{ code: '(after pathology)', desc: 'Code K90.0 only if celiac disease is confirmed; otherwise code the indication' }] }),
    },
    {
      id: 'lipoma', test: (t) => /lipoma|pillow sign/i.test(t),
      build: (t, s) => { const sz = sizeMm(t); return { title: cap(`${sz ? fmtSize(sz) + ' ' : ''}submucosal lesion with positive pillow sign consistent with lipoma in the ${s ? s.name : 'colon'}`), icd: [{ code: 'D17.5', desc: 'Benign lipomatous neoplasm of intra-abdominal organs' }] }; },
    },
    {
      id: 'melanosis', test: (t) => /melanosis/i.test(t),
      build: () => ({ title: 'Melanosis coli', icd: [{ code: 'K63.89', desc: 'Other specified diseases of intestine' }] }),
    },
    {
      id: 'blood', test: (t) => /(fresh|old|red|altered) blood|coffee[- ]ground|hematin/i.test(t),
      build: (t, s) => ({ title: cap(`${/coffee|hematin|old|altered/i.test(t) ? 'Coffee-ground / old blood' : 'Fresh blood'} in the ${s ? s.name : 'lumen'}`), icd: [] }),
    },
    {
      id: 'normal', test: (t) => /normal|unremarkable|no (abnormal|lesions|polyps)|z[- ]line[^.]*\bregular/i.test(t),
      build: (t, s) => {
        if (/(entire|whole|rest of|remainder of)/i.test(t) && /exam|colon|examined/i.test(t)) return { title: 'The remainder of the examined mucosa was normal', normal: true, icd: [] };
        if (/z[- ]line/i.test(t)) { const cm = (t.match(/(\d+)\s*cm/i) || [])[1]; return { title: `The Z-line was regular${cm ? ' at ' + cm + ' cm from the incisors' : ''}`, normal: true, icd: [] }; }
        return { title: `The ${s ? s.name : 'examined mucosa'} ${s && /s$/.test(s.name) ? 'were' : 'was'} normal`, normal: true, icd: [] };
      },
    },
  ];

  // --------------------------------------------- procedure-level statements
  function parseGlobal(t, g) {
    let used = false;
    // Boston Bowel Prep Scale e.g. "Boston 3 3 3", "BBPS 2-3-3", "Boston 9"
    let m = t.match(/(?:boston|BBPS|prep score)\D{0,20}(\d)\D{1,6}(\d)\D{1,6}(\d)\b/i);
    if (m) { g.bbps = [+m[1], +m[2], +m[3]]; used = true; }
    else if ((m = t.match(/(?:boston|BBPS)\D{0,20}(\d)\b/i))) { g.bbpsTotal = +m[1]; used = true; }
    m = t.match(/\b(excellent|good|adequate|fair|poor|inadequate)\b[^.]{0,20}\b(prep|preparation)|(prep|preparation)[^.]{0,20}\b(excellent|good|adequate|fair|poor|inadequate)\b/i);
    if (m) { g.prepWord = (m[1] || m[4]).toLowerCase(); used = true; }
    if (/(cecum|cecal)[^.]{0,30}(reached|intubat|identified)|reached the cecum|to the cecum|cecal intubation/i.test(t)) { g.cecum = true; used = true; }
    if (/appendiceal orifice|ileocecal valve|\bAO\b/i.test(t) && /photo|identif|seen|visual|landmark|reached/i.test(t)) { g.landmarks = true; g.cecum = true; used = true; }
    if (/(terminal ileum|\bTI\b)[^.]{0,30}(intubat|entered|examined|reached)|intubated the (terminal ileum|TI)/i.test(t)) {
      g.ti = true; used = !/(abnormal|ulcer|inflam|erythema|ileitis|aphth)/i.test(t) && (used || true);
      if (/normal/i.test(t)) g.tiNormal = true;
    }
    if (/(neo-?terminal ileum|anastomosis)/i.test(t) && /intubat|reached/i.test(t)) { g.anastomosis = true; }
    m = t.match(/withdrawal(?: time)?[^\d]{0,15}(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*minutes? (of )?withdrawal/i);
    if (m) { g.withdrawal = parseFloat(m[1] || m[2]); used = true; }
    if (/retroflex/i.test(t)) { g.retroflexion = g.retroflexion || []; g.retroflexion.push(t); used = used || !/hemorrhoid|polyp|hernia/i.test(t); }
    if (/incomplete|unable to (reach|advance)|could not (reach|advance)|aborted|terminated|discontinued/i.test(t)) {
      g.incomplete = true;
      g.incompleteReason = t;
      const bm = t.match(/(?:beyond|past|to|at|reached)\s+the\s+([a-z ]+?)(?:\s+(?:due|because|secondary|from)|[,.]|$)/i);
      const reached = (bm && findSite(bm[1])) || (/unable to reach|could not reach/i.test(t) ? null : findSite(t));
      if (reached) g.furthest = reached.name;
      if (/discontinued|aborted|terminated|hypox|hypotens|desat|unstable|risk/i.test(t)) g.discontinuedForRisk = true;
      used = true;
    }
    m = t.match(/(propofol|MAC|monitored anesthesia|general anesthesia|moderate sedation|conscious sedation|midazolam|versed|fentanyl|no sedation|unsedated)/i);
    if (m && /sedat|anesthes|propofol|midazolam|versed|fentanyl|mac\b/i.test(t) && !findSite(t)) { g.sedation = t; used = true; }
    if (/(scope|endoscope) (was )?(advanced|passed|inserted)/i.test(t) && !/(polyp|mass|ulcer|lesion)/i.test(t)) {
      if (/second portion|D2|duoden/i.test(t)) g.d2 = true;
      used = true;
    }
    if (/\bEUS\b|endoscopic ultrasound/i.test(t)) g.warnings.push('EUS dictation detected; EUS is not yet supported.');
    return used;
  }

  // ----------------------------------------------------------- segmenting
  // ========================================================= AUTOCORRECT
  // Common speech-recognition mis-hearings of GI / ERCP terms (iPhone keyboard dictation,
  // browser speech). Applied before parsing; every change is reported so the physician sees it.
  // [pattern, replacement]. Patterns are case-insensitive and matched on word boundaries.
  const CORRECTIONS = [
    // procedures / instruments
    [/\bE\.? ?R\.? ?C\.? ?P\b|\bERC P\b/, 'ERCP'],
    [/\bduo ?d[ie]no ?scope\b|\bduodenal scope\b|\bdo odeno ?scope\b/, 'duodenoscope'],
    [/\bsphinc?ter ?(?:a |o |oh )?tome\b|\bsphincter ?tone\b|\bsphincterotone\b|\bsphinx (?:a |o )?tome\b/, 'sphincterotome'],
    [/\bsphinc?ter ?(?:oughta|otto|auto|a toe|o toe|to|ought to) ?(?:me|mi|my)\b|\bsphincter ?otomy\b|\bsphinx ?(?:router|rotter|otter|oughta) ?(?:me|mi)\b|\bsphincter rot(?:o|a)my\b/, 'sphincterotomy'],
    [/\bpap(?:p)?ill?(?:o|a) ?(?:to|toe) ?(?:me|mi|my)\b|\bpap(?:p)?ill?(?:o|a) ?tummy\b|\bpap a lot to me\b|\bpapillo ?tomy\b/, 'papillotomy'],
    [/\b(?:col+|cola|coal|cool|co|ko)[- ]?(?:an|in|on|en)?[- ]?(?:geo|gio|jio|g ?o) ?gram(s?)\b|\bcollagen ?gram(s?)\b|\bcolangiogram(s?)\b|\bco-?angiogram(s?)\b|\bcholangio gram(s?)\b|\bcolin ?geogram(s?)\b/, 'cholangiogram$1$2$3$4$5$6'],
    [/\bpancrea(?:to|ta|tic|t a| to) ?gram(s?)\b|\bpancreatagram(s?)\b/, 'pancreatogram$1$2'],
    [/\b(?:col+|cola|co|ko)[- ]?(?:an|in|on)?[- ]?(?:geo|gio|jio) ?scop(y|ies)\b|\bcolon ?geoscopy\b|\bcholangio ?scopy\b/, 'cholangioscopy'],
    [/\bpancrea(?:to|ta) ?scopy\b/, 'pancreatoscopy'],
    [/\bspy ?glass\b/, 'SpyGlass'],
    [/\b(BSC|Boston Scientific) (?:dream|drm|team) ?(?:to|tome|tone|time|tom)\b/, '$1 Dreamtome'],
    [/\bdream ?(?:tome|tone|tom)\b/, 'Dreamtome'],
    [/\b(?:oh|o|zero) ?(?:\.|point) ?(0\d{1,2})\b/, '0.$1'],
    [/(^|[\s(])\.(0\d{2})\b/, '$10.$2'],
    [/\b(CBD|bile duct|biliary|PD|pancreatic duct|duct|papilla|ampulla) (?:candidate|candidated|can be dated|candy dated)\b/, '$1 cannulated'],
    [/\b(?:candidation|candy nation)\b/, 'cannulation'],
    [/\bbill?(?:y|ie|ey|iary|ary)? ?(?:citron|sit ?tron|sphinc ?tron|sitter ?on|sit run|sphincter ?Ron)\b/, 'biliary sphincterotomy'],
    [/\b(?:billy|billie|billary|bilary)\b(?= ?(?:stent|duct|tree|sphinc|cannul|stricture|drain|sludge|obstruct|leak|dilat|system|access|sweep))/, 'biliary'],
    [/\b(?:fluoro|floor|flora|floro|fluro) ?o? ?scopy\b/, 'fluoroscopy'],
    [/\b(?:fluoro|floor o|flora|floro|fluro) time\b/, 'fluoroscopy time'],
    [/\b(?:litho|lethal|lytho|litho trip) ?trip?(?:sy|see|c)\b/, 'lithotripsy'],
    [/\bcan ?(?:nu|u|you|new) ?(?:la|lay|li) ?(?:tion|shun|sean|zation)\b|\bcan relation\b|\bcannulization\b/, 'cannulation'],
    [/\bcan ?(?:nu|u|you|new) ?(?:la|lay) ?ted\b/, 'cannulated'],
    [/\bcan ?(?:nu|u|you|new) ?late\b/, 'cannulate'],
    [/\b(?:in|en)do ?meth(?:a|o)? ?(?:cin|sin|seen|son)\b/, 'indomethacin'],
    // anatomy - biliary/pancreatic
    [/\bpapaya\b|\bpap+ill?a\b|\bpapilla's\b/, 'papilla'],
    [/\bam ?pull?(?:a|uh)\b|\bampule a\b|\bampula\b/, 'ampulla'],
    [/\bperr?(?:y|i)[- ]?ampullary\b/, 'periampullary'],
    [/\b(bile|biliary|pancreatic|cystic|hepatic|common|main|ventral|dorsal|accessory) ducks?\b/, '$1 duct'],
    [/\bcommon (?:pile|bowl|bial|bio|vile|file) (?:duct|duck)\b|\bcommon bile duck\b/, 'common bile duct'],
    [/\b(?:bile|bowel|vile) duck\b/, 'bile duct'],
    [/\bsee ?B ?D\b|\bC ?B ?D\b|\bC\.B\.D\.?/, 'CBD'],
    [/\bsister duct\b|\bsystic duct\b/, 'cystic duct'],
    [/\b(?:hi|high) ?(?:lar|ler|ller)\b/, 'hilar'],
    [/\bclass? ?kin\b|\bklatskin\b/, 'Klatskin'],
    [/\b(?:col+(?:ie|y|i)|cola|coal|coli|kohl?i?) ?(?:doco|doc o|dako|dico|doko|dock o) ?(?:lith|lyth)(?:iasis|y asis|ia sis|eye asis)\b|\bcholedoco ?lithiasis\b/, 'choledocholithiasis'],
    [/\bchole ?docho\b|\bcolly doco\b/, 'choledocho'],
    [/\bco(?:la|le|l) ?angitis\b|\bcholangitis\b|\bcolon itis\b(?=.{0,30}(bile|biliary|CBD|duct|pus))/, 'cholangitis'],
    [/\bpneumo ?bilia\b|\bnew mo ?bilia\b/, 'pneumobilia'],
    [/\bpancreas? ?divisum\b|\bpancreas devices? um\b/, 'pancreas divisum'],
    [/\bsantorini\b/, 'Santorini'],
    // devices / sizes
    [/(\d+) ?(?:friends?|fringe|frenchs?|fr\.)(?=\W|$)/, '$1 French'],
    [/\bstints?\b/, (m) => (/s$/i.test(m) ? 'stents' : 'stent')],
    [/\bpig ?tail\b/, 'pigtail'],
    [/\bself expanding metal stent\b|\bsems\b/, (m) => (/sems/i.test(m) ? 'SEMS' : 'self-expanding metal stent')],
    [/\bballoon (?:sweet|swept|swipe|suite)\b/, 'balloon sweep'],
    [/\bsavory\b/, 'Savary'],
    // luminal GI
    [/\bterminal ilium\b/, 'terminal ileum'],
    [/\bproxima\b/, 'proximal'],
    [/\b(filling )(?:defecet|defeat|deflect|defekt|defecit)(s?)\b/, '$1defect$2'],
    [/\bdefecet\b/, 'defect'],
    [/\bilium\b(?=.{0,40}(intubat|cecum|terminal|ileocecal|colon))/, 'ileum'],
    [/\bil(?:i|e)o ?cecal\b/, 'ileocecal'],
    [/\bappendic(?:ial|ular|e)? orifice\b|\bappendix orifice\b/, 'appendiceal orifice'],
    [/\b(?:secum|see come|C come)\b/, 'cecum'],
    [/\bcecil\b|\bsessil\b/, 'sessile'],
    [/\bpe ?dunk(?:le|el|u) ?(?:ated|lated)\b/, 'pedunculated'],
    [/\b(?:pollock|polop|polyps's|paulette)\b/, 'polyp'],
    [/\b(cold|hot) snores?\b/, '$1 snare'],
    [/\b(?:for ?seps|4 ?ceps|four ?seps)\b/, 'forceps'],
    [/\bbio ?(?:sea|see|psy)\b/, 'biopsy'],
    [/\bbio ?(?:sees|seas)\b/, 'biopsies'],
    [/\bretro ?(?:flexion|flection|flecks?ion)\b/, 'retroflexion'],
    [/\bdiverticul(?:ar|a) (?:sis|osis)\b/, 'diverticulosis'],
    [/\bhemo ?roids?\b|\bhemorrhoid's\b/, 'hemorrhoids'],
    [/\bsigma ?(?:eyed|oid)\b/, 'sigmoid'],
    [/\b(?:shots? ?key|schatzky|shatsky|shatski)\b/, 'Schatzki'],
    [/\bbarrette'?s\b/, "Barrett's"],
    [/\besophagus ?itis\b|\besophag(?:a|i)tis\b/, 'esophagitis'],
    [/\b(?:L ?A|l\.a\.) (?:great|grey|gray)\b/, 'LA grade'],
    [/\bhigh ?(?:attle|atal|addle)\b/, 'hiatal'],
    [/\bage ?pylori\b|\bH ?\.? ?pilori\b/, 'H. pylori'],
    [/\b(?:sealy ?act|seliac|celiacs?)\b/, 'celiac'],
    [/\bangio ?ectasias?\b/, (m) => (/s$/i.test(m) ? 'angioectasias' : 'angioectasia')],
    [/\b(esophageal|gastric|fundal) (?:various|very sees|vary sees)\b/, '$1 varices'],
    [/\bforest (class|1|2|3|I|II|III)\b/, 'Forrest $1'],
    [/\bboss? ?ton (\d)/, 'Boston $1'],
    [/\bmilli ?meters?\b/, 'mm'],
  ];

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // user: [{heard, meant}] ; ignore: list of corrected words the user does not want changed
  function autocorrect(text, user, ignore) {
    const changes = new Map();
    const skip = new Set((ignore || []).map((x) => x.toLowerCase()));
    let t = text || '';
    const rec = (from, to) => { if (from.toLowerCase() === to.toLowerCase()) return; const k = from.toLowerCase() + '→' + to; const c = changes.get(k) || { from, to, n: 0 }; c.n++; changes.set(k, c); };
    (user || []).forEach(({ heard, meant }) => {
      if (!heard || !heard.trim() || meant === undefined) return;
      const re = new RegExp('(^|[^\\w])(' + escRe(heard.trim()).replace(/\s+/g, '\\s+') + ')(?=$|[^\\w])', 'gi');
      t = t.replace(re, (m, pre, w) => { rec(w, meant); return pre + meant; });
    });
    CORRECTIONS.forEach(([re, rep]) => {
      const g = new RegExp(re.source, 'gi');
      t = t.replace(g, (...a) => {
        const m = a[0];
        let out = typeof rep === 'function' ? rep(m) : rep.replace(/\$(\d)/g, (x, i) => a[+i] || '');
        if (skip.has(out.toLowerCase()) || skip.has(m.toLowerCase())) return m;
        rec(m, out);
        return out;
      });
    });
    return { text: t, changes: [...changes.values()] };
  }

  function segment(text) {
    let t = normalizeNumbers(text || '');
    // spoken punctuation / commands
    t = t.replace(/\b(next finding|new finding|next|period|full stop|new line|newline)\b/gi, '\n');
    t = t.replace(/\bcomma\b/gi, ',');
    return t.split(/\n|(?<=[a-z0-9)%])\.\s+|;\s*/i).map((s) => s.trim().replace(/\.$/, '')).filter((s) => s.length > 1);
  }

  // A segment like "sigmoid colon" alone, followed by "6 mm polyp cold snare",
  // should carry the site forward.
  function parse(text, opts) {
    opts = opts || {};
    const segs = segment(text);
    const g = { warnings: [] };
    const findings = [];
    let carrySite = null;
    let polypNo = 0;

    segs.forEach((seg) => {
      const site = findSite(seg);
      const rule = RULES.find((r) => r.test(seg));
      const isGlobal = parseGlobal(seg, g);
      if (!rule) {
        if (site && seg.split(/\s+/).length <= 5 && !isGlobal) { carrySite = site; return; }
        if (!isGlobal) g.unparsed = (g.unparsed || []).concat(seg);
        return;
      }
      if (isGlobal && rule.id === 'normal') return; // e.g. "TI intubated, normal" handled globally
      const s = site || carrySite;
      const f = rule.build(seg, s);
      f.rule = rule.id;
      f.site = s ? s.name : null;
      f.organ = s ? s.organ : (rule.id === 'hemorrhoids' || rule.id === 'diverticulosis' ? 'colon' : null);
      f.source = seg;
      f.interventions = detectInterventions(seg);
      f.retrieval = retrievalText(seg);
      f.specimen = f.interventions.some((i) => ['snare', 'emr', 'biopsy', 'hotForceps'].includes(i.kind)) && !/not retrieved|unable to retrieve/i.test(seg);
      if (f.polyp) f.polypNo = ++polypNo;
      if (/retroflex/i.test(seg)) f.retroflexion = true;
      findings.push(f);
      carrySite = s;
    });

    // Lines with an intervention but no recognisable finding, e.g. "random biopsies of the duodenum"
    (g.unparsed || []).slice().forEach((seg) => {
      const iv = detectInterventions(seg);
      if (iv.length) {
        const s = findSite(seg);
        if (iv.length === 1 && iv[0].kind === 'tattoo') {
          findings.push({ rule: 'tattoo', title: cap(`Submucosal tattoo placed ${(seg.match(/(distal|proximal|opposite|adjacent)[^,.]*/i) || ['at the site'])[0]}${s ? ' in the ' + s.name : ''}`), site: s ? s.name : (carrySite ? carrySite.name : null), organ: s ? s.organ : (carrySite ? carrySite.organ : 'colon'), source: seg, interventions: iv, normal: false, icd: [], specimen: false, retrieval: '' });
          g.unparsed = g.unparsed.filter((x) => x !== seg);
          return;
        }
        const random = /random|to rule out|r\/o|for (celiac|h\.? ?pylori|microscopic|EoE|eosinophil)|mapping/i.test(seg);
        findings.push({
          rule: 'biopsyOnly', title: cap(`${random ? 'Biopsies' : 'Tissue sampling'} of the ${s ? s.name : 'mucosa'}${/(celiac|h\.? ?pylori|microscopic|EoE|eosinophil)/i.test(seg) ? ' ' + (seg.match(/for [^,.]+/i) || [''])[0].replace(/^for/i, 'to evaluate for') : ''}`),
          site: s ? s.name : null, organ: s ? s.organ : null, source: seg, interventions: iv, normal: random, icd: [],
          specimen: iv.some((i) => ['snare', 'emr', 'biopsy', 'hotForceps'].includes(i.kind)), retrieval: '',
        });
        g.unparsed = g.unparsed.filter((x) => x !== seg);
      }
    });

    const procedure = opts.procedure || inferProcedure(findings, g);
    return { procedure, findings, global: g, segments: segs };
  }

  function inferProcedure(findings, g) {
    const organs = new Set(findings.map((f) => f.organ).filter(Boolean));
    const upper = ['esophagus', 'stomach', 'duodenum'].some((o) => organs.has(o));
    const lower = organs.has('colon') || organs.has('rectum') || g.cecum || g.bbps || g.prepWord;
    if (upper && lower) return 'both';
    return upper ? 'egd' : 'colonoscopy';
  }

  // ------------------------------------------------------------ indications
  const INDICATIONS = {
    colonoscopy: [
      { id: 'screen_avg', label: 'Screening, average risk', icd: [{ code: 'Z12.11', desc: 'Encounter for screening for malignant neoplasm of colon' }], screening: 'average' },
      { id: 'screen_fhx', label: 'Screening, family history of colon cancer', icd: [{ code: 'Z12.11', desc: 'Encounter for screening for malignant neoplasm of colon' }, { code: 'Z80.0', desc: 'Family history of malignant neoplasm of digestive organs' }], screening: 'high' },
      { id: 'surv_adenoma', label: 'Surveillance, history of adenomatous/serrated polyps', icd: [{ code: 'Z12.11', desc: 'Encounter for screening for malignant neoplasm of colon' }, { code: 'Z86.0101', desc: 'Personal history of adenomatous and serrated colon polyps' }], screening: 'high' },
      { id: 'surv_hyperplastic', label: 'Surveillance, history of hyperplastic polyps', icd: [{ code: 'Z12.11', desc: 'Encounter for screening for malignant neoplasm of colon' }, { code: 'Z86.0102', desc: 'Personal history of hyperplastic colon polyps' }], screening: 'high' },
      { id: 'surv_crc', label: 'Surveillance, personal history of colon cancer', icd: [{ code: 'Z08', desc: 'Encounter for follow-up exam after completed treatment for malignant neoplasm' }, { code: 'Z85.038', desc: 'Personal history of other malignant neoplasm of large intestine' }], screening: 'high' },
      { id: 'pos_stool', label: 'Positive stool test (FIT / multitarget stool DNA)', icd: [{ code: 'R19.5', desc: 'Other fecal abnormalities (positive FIT / sDNA)' }], screening: 'followon' },
      { id: 'hematochezia', label: 'Rectal bleeding / hematochezia', icd: [{ code: 'K62.5', desc: 'Hemorrhage of anus and rectum' }] },
      { id: 'ida', label: 'Iron deficiency anemia', icd: [{ code: 'D50.9', desc: 'Iron deficiency anemia, unspecified' }] },
      { id: 'diarrhea', label: 'Chronic diarrhea', icd: [{ code: 'R19.7', desc: 'Diarrhea, unspecified' }] },
      { id: 'bowel_habit', label: 'Change in bowel habits', icd: [{ code: 'R19.4', desc: 'Change in bowel habit' }] },
      { id: 'abd_pain', label: 'Abdominal pain', icd: [{ code: 'R10.9', desc: 'Unspecified abdominal pain (use a site-specific R10.x if known)' }] },
      { id: 'ibd', label: 'IBD evaluation / surveillance', icd: [{ code: 'K51.90', desc: 'Ulcerative colitis, unspecified (or K50.x Crohn\'s) — refine' }] },
      { id: 'other', label: 'Other (type below)', icd: [] },
    ],
    egd: [
      { id: 'dysphagia', label: 'Dysphagia', icd: [{ code: 'R13.10', desc: 'Dysphagia, unspecified (refine to R13.1x phase if known)' }] },
      { id: 'gerd', label: 'GERD / heartburn', icd: [{ code: 'K21.9', desc: 'Gastro-esophageal reflux disease without esophagitis' }] },
      { id: 'epigastric', label: 'Epigastric pain / dyspepsia', icd: [{ code: 'R10.13', desc: 'Epigastric pain' }] },
      { id: 'ida', label: 'Iron deficiency anemia', icd: [{ code: 'D50.9', desc: 'Iron deficiency anemia, unspecified' }] },
      { id: 'melena', label: 'Melena', icd: [{ code: 'K92.1', desc: 'Melena' }] },
      { id: 'hematemesis', label: 'Hematemesis', icd: [{ code: 'K92.0', desc: 'Hematemesis' }] },
      { id: 'nv', label: 'Nausea and vomiting', icd: [{ code: 'R11.2', desc: 'Nausea with vomiting, unspecified' }] },
      { id: 'barrett_surv', label: 'Barrett\'s esophagus surveillance', icd: [{ code: 'K22.70', desc: 'Barrett\'s esophagus without dysplasia' }] },
      { id: 'varices_screen', label: 'Variceal screening (cirrhosis)', icd: [{ code: 'K74.60', desc: 'Unspecified cirrhosis of liver (refine)' }] },
      { id: 'weight_loss', label: 'Weight loss', icd: [{ code: 'R63.4', desc: 'Abnormal weight loss' }] },
      { id: 'celiac', label: 'Suspected celiac disease', icd: [{ code: 'R19.7', desc: 'Diarrhea, unspecified (code the symptom/lab prompting evaluation)' }] },
      { id: 'food_impaction', label: 'Food impaction', icd: [{ code: 'T18.128A', desc: 'Food in esophagus causing other injury, initial encounter' }] },
      { id: 'other', label: 'Other (type below)', icd: [] },
    ],
  };

  // ---------------------------------------------------------------- coding
  // Ranked roughly by work RVU so the highest-valued code is primary.
  const COLON_CPT = {
    emr: { code: '45390', desc: 'Colonoscopy with endoscopic mucosal resection', rank: 10 },
    ablation: { code: '45388', desc: 'Colonoscopy with ablation of tumor(s)/polyp(s)/lesion(s)', rank: 9 },
    dilBalloon: { code: '45386', desc: 'Colonoscopy with transendoscopic balloon dilation', rank: 8 },
    snare: { code: '45385', desc: 'Colonoscopy with removal of tumor(s)/polyp(s)/lesion(s) by snare technique', rank: 7 },
    bleedControl: { code: '45382', desc: 'Colonoscopy with control of bleeding, any method', rank: 6 },
    hotForceps: { code: '45384', desc: 'Colonoscopy with removal of tumor(s)/polyp(s)/lesion(s) by hot biopsy forceps', rank: 5 },
    foreignBody: { code: '45379', desc: 'Colonoscopy with removal of foreign body(s)', rank: 4 },
    injection: { code: '45381', desc: 'Colonoscopy with directed submucosal injection(s), any substance', rank: 3 },
    tattoo: { code: '45381', desc: 'Colonoscopy with directed submucosal injection(s), any substance (tattoo)', rank: 3 },
    biopsy: { code: '45380', desc: 'Colonoscopy with biopsy, single or multiple', rank: 2 },
    banding: { code: '45398', desc: 'Colonoscopy with band ligation(s) (e.g., hemorrhoids)', rank: 1 },
  };
  const EGD_CPT = {
    emr: { code: '43254', desc: 'EGD with endoscopic mucosal resection', rank: 12 },
    ablation: { code: '43270', desc: 'EGD with ablation of tumor(s)/polyp(s)/lesion(s)', rank: 11 },
    bleedControl: { code: '43255', desc: 'EGD with control of bleeding, any method', rank: 10 },
    banding: { code: '43244', desc: 'EGD with band ligation of esophageal/gastric varices', rank: 9 },
    sclero: { code: '43243', desc: 'EGD with injection sclerosis of esophageal/gastric varices', rank: 9 },
    foreignBody: { code: '43247', desc: 'EGD with removal of foreign body(s)', rank: 8 },
    dilBalloonLarge: { code: '43233', desc: 'EGD with esophageal balloon dilation, 30 mm diameter or larger', rank: 7 },
    dilBalloon: { code: '43249', desc: 'EGD with transendoscopic balloon dilation of esophagus, less than 30 mm', rank: 7 },
    dilBalloonGastric: { code: '43245', desc: 'EGD with dilation of gastric/duodenal stricture(s) (e.g., balloon, bougie)', rank: 7 },
    dilWire: { code: '43248', desc: 'EGD with insertion of guide wire followed by passage of dilator(s) through esophagus over guide wire', rank: 6 },
    snare: { code: '43251', desc: 'EGD with removal of tumor(s)/polyp(s)/lesion(s) by snare technique', rank: 5 },
    hotForceps: { code: '43250', desc: 'EGD with removal of tumor(s)/polyp(s)/lesion(s) by hot biopsy forceps', rank: 4 },
    injection: { code: '43236', desc: 'EGD with directed submucosal injection(s), any substance', rank: 3 },
    tattoo: { code: '43236', desc: 'EGD with directed submucosal injection(s), any substance', rank: 3 },
    biopsy: { code: '43239', desc: 'EGD with biopsy, single or multiple', rank: 2 },
  };

  function codeProcedure(kind, findings, g, ctx) {
    const isColon = kind === 'colonoscopy';
    const table = isColon ? COLON_CPT : EGD_CPT;
    const notes = [];
    const lines = [];
    const byKind = new Map(); // cpt code -> {entry, lesions:Set}

    findings.forEach((f, idx) => {
      const kinds = new Set(f.interventions.map((i) => i.kind));
      // Same-lesion bundling: biopsy then snare of the same lesion -> snare only.
      if (kinds.has('snare') && kinds.has('biopsy')) { kinds.delete('biopsy'); notes.push(`Finding ${idx + 1}: biopsy and snare of the same lesion; only the snare code is reported.`); }
      if (kinds.has('emr')) { if (kinds.has('injection') || kinds.has('snare')) notes.push(`Finding ${idx + 1}: submucosal lift and snare are included in EMR.`); kinds.delete('injection'); kinds.delete('snare'); }
      if (kinds.has('clipProphylactic')) notes.push(`Finding ${idx + 1}: prophylactic clip after polypectomy is not separately reportable as control of bleeding.`);
      if (kinds.has('bleedControl') && f.interventions.some((i) => i.kind === 'bleedControl') && f.polyp) {
        notes.push(`Finding ${idx + 1}: control of bleeding is reportable only if bleeding was not caused by the procedure itself. Verify before billing ${isColon ? '45382' : '43255'}.`);
      }
      if (!isColon && kinds.has('banding') && f.rule !== 'varices') {
        notes.push(`Finding ${idx + 1}: EGD band ligation code 43244 is for varices; non-variceal banding should be reviewed.`);
      }
      kinds.forEach((k) => {
        let key = k;
        if (!isColon && k === 'dilBalloon') {
          const iv = f.interventions.find((i) => i.kind === 'dilBalloon');
          if (f.organ === 'stomach' || f.organ === 'duodenum') key = 'dilBalloonGastric';
          else if (iv && iv.size && iv.size.max >= 30) key = 'dilBalloonLarge';
        }
        if (!isColon && k === 'dilBougie') { notes.push('Maloney bougie dilation is reported separately as 43450 (not an EGD code); confirm with your coder.'); return; }
        const e = table[key];
        if (!e) return;
        const cur = byKind.get(e.code) || { entry: e, lesions: new Set() };
        cur.lesions.add(idx);
        byKind.set(e.code, cur);
      });
    });

    if (byKind.has(isColon ? '45381' : '43236') && (byKind.has(isColon ? '45390' : '43254'))) notes.push('Tattoo/injection with EMR: the lift injection is included in EMR; a separate tattoo for localization may be reported with modifier 59/XS. Check payer edits.');
    if (!byKind.size) {
      lines.push({ code: isColon ? '45378' : '43235', desc: isColon ? 'Colonoscopy, flexible; diagnostic' : 'EGD, flexible, transoral; diagnostic', mods: [] });
    } else {
      const arr = [...byKind.values()].sort((a, b) => b.entry.rank - a.entry.rank);
      arr.forEach((x, i) => {
        const mods = [];
        if (i > 0) mods.push('59 or XS');
        lines.push({ code: x.entry.code, desc: x.entry.desc, mods, lesions: x.lesions.size });
      });
      if (arr.length > 1) notes.push('Multiple techniques: modifier 59/XS (or XU) is suggested on secondary codes only when they were used on separate lesions. Same-lesion combinations are bundled. Payers apply the multiple-endoscopy rule automatically.');
    }

    // --- Screening / modifiers / G-codes (colonoscopy)
    const ind = ctx.indication;
    const medicare = ctx.payer === 'medicare';
    if (isColon && ind && ind.screening) {
      const therapeutic = byKind.size > 0;
      if (medicare) {
        if (!therapeutic) {
          const g = ind.screening === 'average' ? { code: 'G0121', desc: 'Colorectal cancer screening; colonoscopy on individual not meeting criteria for high risk' } : { code: 'G0105', desc: 'Colorectal cancer screening; colonoscopy on individual at high risk' };
          lines.splice(0, lines.length, Object.assign(g, { mods: [] }));
        } else {
          lines.forEach((l) => l.mods.unshift('PT'));
          notes.push('Medicare: screening converted to diagnostic/therapeutic, so the PT modifier is appended to the CPT code(s). Through 12/31/2026 the beneficiary owes 15% coinsurance (phasing to 0% by 2030).');
        }
        if (ind.screening === 'followon') {
          lines.forEach((l) => l.mods.push('KX'));
          notes.push('Medicare: follow-on colonoscopy after a positive stool-based screening test is treated as screening. CMS instructs the KX modifier; if no intervention, report G0105/G0121 with KX. Verify with your MAC.');
          if (!therapeutic) lines.splice(0, lines.length, { code: 'G0121 or G0105', desc: 'Screening colonoscopy (G0121 average risk / G0105 high risk) following positive stool test', mods: ['KX'] });
        }
      } else {
        lines.forEach((l) => l.mods.unshift('33'));
        notes.push('Commercial/ACA: modifier 33 marks the service as preventive so cost-sharing is waived where the plan follows ACA rules. Payer policies vary.');
        if (ind.screening === 'followon') notes.push('Commercial: many plans treat colonoscopy after a positive stool test as preventive (Z12.11 first, then R19.5). Check the payer policy.');
      }
    }

    // --- Incomplete exams
    if (isColon && (g.incomplete || (g.cecum === false))) {
      if (medicare) {
        lines.forEach((l) => l.mods.push('53'));
        notes.push('Incomplete colonoscopy: Medicare requires modifier 53 for incomplete colonoscopy. If the scope did not pass the splenic flexure, report flexible sigmoidoscopy (45330 family) instead.');
      } else {
        const mod = g.discontinuedForRisk ? '53' : '52';
        lines.forEach((l) => l.mods.push(mod));
        notes.push(`Incomplete colonoscopy: modifier ${mod} (${mod === '53' ? 'discontinued for patient risk' : 'reduced service, e.g., poor prep or anatomy'}). If the scope did not pass the splenic flexure, report flexible sigmoidoscopy instead. If the patient returns for a repeat after poor prep, some payers want modifier 73/74 or a specific approach.`);
      }
    }
    if (!isColon && g.incomplete) {
      lines.forEach((l) => l.mods.push(g.discontinuedForRisk ? '53' : '52'));
      notes.push('Incomplete EGD: modifier 52 if the duodenum was not reached for non-risk reasons (e.g., obstruction), 53 if discontinued for patient risk. Esophagoscopy codes (43200 family) apply if only the esophagus was examined intentionally.');
    }

    return { lines, notes };
  }

  function diagnosisCodes(kind, findings, ctx) {
    const ind = ctx.indication;
    const out = [];
    const fCodes = [];
    findings.forEach((f) => (f.icd || []).forEach((c) => fCodes.push(Object.assign({ from: f.title }, c))));
    const indCodes = (ind ? ind.icd : []).map((c) => Object.assign({ from: 'Indication' }, c));
    if (ctx.indicationOther) indCodes.push({ code: '(code)', desc: `Indication: ${ctx.indicationOther}`, from: 'Indication' });
    const screening = kind === 'colonoscopy' && ind && ind.screening && ind.screening !== 'followon';
    if (screening) {
      // Screening code first, then findings, then risk factors.
      out.push(indCodes[0]);
      fCodes.forEach((c) => out.push(c));
      indCodes.slice(1).forEach((c) => out.push(c));
    } else if (kind === 'colonoscopy' && ind && ind.screening === 'followon') {
      out.push({ code: 'Z12.11', desc: 'Encounter for screening for malignant neoplasm of colon', from: 'Indication' });
      indCodes.forEach((c) => out.push(c));
      fCodes.forEach((c) => out.push(c));
    } else {
      // Diagnostic: findings that explain the symptom first; keep the indication too.
      fCodes.forEach((c) => out.push(c));
      indCodes.forEach((c) => out.push(c));
    }
    return uniqBy(out.filter(Boolean), (c) => c.code + c.desc);
  }

  // ----------------------------------------------------------- report text
  function bbpsText(g) {
    if (g.bbps) {
      const total = g.bbps.reduce((a, b) => a + b, 0);
      return `The quality of the bowel preparation was evaluated using the Boston Bowel Preparation Scale (BBPS), with a total score of ${total} (right colon ${g.bbps[0]}, transverse colon ${g.bbps[1]}, left colon ${g.bbps[2]}). ${total >= 6 && Math.min(...g.bbps) >= 2 ? 'The preparation was adequate.' : 'The preparation was inadequate.'}`;
    }
    if (g.bbpsTotal !== undefined) return `Boston Bowel Preparation Scale total score ${g.bbpsTotal}.`;
    if (g.prepWord) return `The quality of the bowel preparation was ${g.prepWord}.`;
    return 'The quality of the bowel preparation was [not dictated].';
  }

  function prepAdequate(g) {
    if (g.bbps) return g.bbps.reduce((a, b) => a + b, 0) >= 6 && Math.min(...g.bbps) >= 2;
    if (g.bbpsTotal !== undefined) return g.bbpsTotal >= 6;
    if (g.prepWord) return !/poor|inadequate/.test(g.prepWord);
    return null;
  }

  function findingSentence(f, n) {
    let s = f.title;
    const ivs = f.interventions.filter((i) => i.kind !== 'clipProphylactic');
    const parts = [];
    if (f.paris) parts.push(`Paris classification ${f.paris.replace(/\s+/g, '')}`);
    let sent = s + (parts.length ? ` (${parts.join(', ')})` : '') + '.';
    if (ivs.length) {
      const verbs = ivs.map((i) => {
        switch (i.kind) {
          case 'snare': case 'emr': case 'hotForceps': return `${f.polyp || f.mass ? (f.polypCount > 1 ? 'They were' : 'It was') + ' removed' : 'Removal was performed'} with a ${i.label}`;
          case 'biopsy': return f.polyp ? `${f.polypCount > 1 ? 'They were' : 'It was'} removed with a cold forceps` : `Biopsies were taken with a cold forceps for histology${(f.source.match(/(?:for|to (?:rule out|evaluate for)|r\/o)\s+(h\.? ?pylori|celiac( disease)?|eosinophilic esophagitis|EoE|microscopic colitis|dysplasia|Barrett'?s)/i) || [])[1] ? ' to evaluate for ' + f.source.match(/(?:for|to (?:rule out|evaluate for)|r\/o)\s+(h\.? ?pylori|celiac( disease)?|eosinophilic esophagitis|EoE|microscopic colitis|dysplasia|Barrett'?s)/i)[1].replace(/h\.? ?pylori/i, 'H. pylori') : ''}`;
          case 'tattoo': return 'The area was tattooed with an injection of carbon-based ink (Spot) for future localization';
          case 'injection': return 'Submucosal injection was performed';
          case 'bleedControl': return `Hemostasis was achieved with ${i.label}`;
          case 'banding': return `Band ligation was performed (${i.label})`;
          case 'sclero': return 'Sclerotherapy was performed';
          case 'ablation': return `${cap(i.label)} was applied for ablation`;
          case 'dilWire': case 'dilBalloon': case 'dilBougie': return `${cap(i.label)} was performed`;
          case 'foreignBody': return 'The foreign body was removed';
          default: return cap(i.label);
        }
      });
      sent += ' ' + verbs.join('. ') + '.';
    }
    const clip = f.interventions.find((i) => i.kind === 'clipProphylactic');
    if (clip) sent += ` To prevent bleeding after the polypectomy, ${clip.label.replace(/^1 /, 'one ')} ${clip.n > 1 ? 'were' : 'was'} placed.`;
    if (f.retrieval) sent += ' ' + f.retrieval;
    if (/no (immediate )?(bleeding|complication)|hemostasis (was )?(confirmed|achieved)/i.test(f.source) && !/Hemostasis was achieved/.test(sent)) sent += ' There was no bleeding at the end of the procedure.';
    return sent;
  }

  function impressionLine(f) {
    let t = f.normal && f.rule === 'normal' && f.site ? `Normal ${f.site}` : f.title;
    const iv = f.interventions.filter((i) => ['snare', 'emr', 'hotForceps', 'biopsy', 'tattoo', 'bleedControl', 'banding', 'ablation', 'dilWire', 'dilBalloon', 'dilBougie', 'foreignBody', 'sclero'].includes(i.kind));
    if (iv.length && f.rule !== 'tattoo') {
      const words = { snare: 'resected and retrieved', emr: 'resected by EMR', hotForceps: 'removed with hot forceps', biopsy: f.polyp ? 'removed with cold forceps' : 'biopsied', tattoo: 'tattooed', bleedControl: 'treated for hemostasis', banding: 'banded', ablation: 'treated with ablation', dilWire: 'dilated', dilBalloon: 'dilated', dilBougie: 'dilated', foreignBody: 'removed', sclero: 'treated with sclerotherapy' };
      let list = uniqBy(iv, (i) => words[i.kind]).map((i) => words[i.kind]);
      if (/not retrieved|unable to retrieve/i.test(f.source)) list = list.map((w) => w.replace(' and retrieved', ', not retrieved'));
      t += ', ' + list.join(' and ');
    }
    return t + '.';
  }

  function recommendations(kind, findings, g, ctx) {
    const r = [];
    const anySpecimen = findings.some((f) => f.specimen);
    const polyps = findings.filter((f) => f.polyp);
    const ind = ctx.indication;
    r.push('Discharge patient to home when criteria are met.');
    r.push(findings.some((f) => f.interventions.some((i) => ['emr', 'dilWire', 'dilBalloon', 'bleedControl', 'banding'].includes(i.kind)))
      ? 'Clear liquid diet for the rest of the day, then advance as tolerated.'
      : 'Resume previous diet.');
    if (anySpecimen) r.push('Await pathology results; the patient will be contacted with results.');
    if (findings.some((f) => f.interventions.some((i) => ['snare', 'emr'].includes(i.kind) && f.size && f.size.max >= 10)))
      r.push('Avoid aspirin and NSAIDs for 7 days after removal of a large polyp; resume anticoagulants per the prescribing physician.');
    if (findings.some((f) => f.mass)) r.push('Obtain CT chest/abdomen/pelvis and CEA as appropriate; refer to surgery/oncology based on pathology.');
    if (kind === 'colonoscopy') {
      const adequate = prepAdequate(g);
      if (adequate === false) r.push('Repeat colonoscopy within 1 year because of inadequate bowel preparation (consider an enhanced prep regimen).');
      else if (g.incomplete) r.push('Complete the examination of the colon (repeat colonoscopy or CT colonography).');
      else if (polyps.length) {
        const big = polyps.some((p) => p.size && p.size.max >= 20);
        if (big && polyps.some((p) => p.interventions.some((i) => i.kind === 'emr') && /piecemeal/i.test(p.source))) r.push('Repeat colonoscopy in 6 months to check the piecemeal resection site (USMSTF 2020).');
        r.push('Repeat colonoscopy for surveillance at an interval based on pathology (USMSTF 2020 guidelines).');
      } else if (ind && ind.id === 'screen_avg' && !findings.some((f) => f.mass)) r.push('Repeat colonoscopy in 10 years for screening (USMSTF 2020), if adequate prep and no high-risk history.');
      else if (ind && ind.id === 'screen_fhx') r.push('Repeat colonoscopy in 5 years for screening given the family history (confirm interval based on degree and age of relative).');
      else if (ind && /surv_/.test(ind.id)) r.push('Repeat colonoscopy for surveillance at an interval based on the prior history and today\'s findings (USMSTF 2020).');
    } else {
      if (findings.some((f) => ['esophagitis', 'ulcer'].includes(f.rule))) r.push('Start/continue PPI twice daily before meals; consider repeat EGD in 8-12 weeks to confirm healing as indicated.');
      if (findings.some((f) => f.rule === 'barrett')) r.push('Barrett\'s surveillance interval based on pathology (ACG guideline).');
      if (findings.some((f) => f.rule === 'ulcer')) r.push('Check H. pylori status on pathology and treat if positive; avoid NSAIDs.');
      if (findings.some((f) => f.rule === 'varices')) r.push('Continue non-selective beta-blocker or banding program as appropriate; repeat EGD for banding per protocol.');
    }
    r.push('Return to the referring physician as needed.');
    return r;
  }

  function buildSection(kind, parsed, ctx) {
    const g = parsed.global;
    const isColon = kind === 'colonoscopy';
    const all = parsed.findings;
    const findings = all.filter((f) => {
      if (!f.organ) return true;
      const upper = ['esophagus', 'stomach', 'duodenum'].includes(f.organ);
      return isColon ? !upper : upper;
    });
    const ind = ctx.indication;
    const L = [];
    const F = {};
    const title = isColon ? 'COLONOSCOPY' : 'ESOPHAGOGASTRODUODENOSCOPY (EGD)';
    F.PROCEDURE = title;
    F.INDICATION = [ind && ind.id !== 'other' ? ind.label : null, ctx.indicationOther].filter(Boolean).join('; ');
    if (isColon) {
      F.EXTENT = g.incomplete ? `Incomplete${g.furthest ? ', to the ' + g.furthest : ''}` : g.ti ? 'Terminal ileum' : g.cecum ? 'Cecum' : '';
      if (g.bbps) F.PREP_SCORE = `BBPS ${g.bbps.reduce((a, b) => a + b, 0)} (${g.bbps.join('-')})`;
      else if (g.bbpsTotal !== undefined) F.PREP_SCORE = `BBPS ${g.bbpsTotal}`;
      else if (g.prepWord) F.PREP_SCORE = cap(g.prepWord);
    } else F.EXTENT = g.incomplete ? `Incomplete${g.furthest ? ', to the ' + g.furthest : ''}` : 'Second portion of the duodenum';
    L.push(`PROCEDURE: ${title}`);
    L.push(`INDICATION: ${[ind && ind.id !== 'other' ? ind.label : null, ctx.indicationOther].filter(Boolean).join('; ') || '[not selected]'}`);
    L.push('');
    L.push('DESCRIPTION OF PROCEDURE:');
    if (isColon) {
      let d = 'After the risks, benefits and alternatives were explained and informed consent was obtained, the patient was placed in the left lateral decubitus position. A digital rectal exam was performed. The colonoscope was inserted through the anus and advanced under direct visualization';
      if (g.incomplete) d += `${g.furthest ? ' to the ' + g.furthest : ''}. The examination was incomplete${g.incompleteReason ? ' (' + g.incompleteReason.replace(/\.$/, '') + ')' : ''}.`;
      else if (g.ti) d += ' to the cecum, identified by the appendiceal orifice and ileocecal valve, and the terminal ileum was intubated.';
      else if (g.cecum) d += ' to the cecum, identified by the appendiceal orifice and ileocecal valve.';
      else d += ' to the [extent not dictated].';
      d += ' The colon was carefully examined on withdrawal.';
      if (g.retroflexion) d += ' Retroflexion was performed in the rectum.';
      L.push(d); F.DESCRIPTION = d;
      L.push(bbpsText(g)); F.PREP = bbpsText(g);
      if (g.withdrawal) { L.push(`Withdrawal time was ${g.withdrawal} minutes.`); F.WITHDRAWAL = `${g.withdrawal} minutes`; }
      L.push('The patient tolerated the procedure well. There were no immediate complications.');
    } else {
      let d = 'After the risks, benefits and alternatives were explained and informed consent was obtained, the patient was placed in the left lateral decubitus position. The endoscope was passed through the mouth under direct visualization';
      d += g.incomplete ? `${g.furthest ? ' to the ' + g.furthest : ''}. The examination was incomplete${g.incompleteReason ? ' (' + g.incompleteReason.replace(/\.$/, '') + ')' : ''}.` : ' and advanced to the second portion of the duodenum.';
      d += ' The esophagus, stomach and duodenum were carefully examined, and retroflexion was performed in the stomach.';
      L.push(d); F.DESCRIPTION = d;
      L.push('The patient tolerated the procedure well. There were no immediate complications.');
    }
    L.push('');
    L.push('FINDINGS:');
    if (!findings.filter((f) => !f.normal).length && !findings.length) {
      L.push(isColon ? '- The entire examined colon appeared normal.' : '- The esophagus, stomach and duodenum appeared normal.');
    }
    findings.forEach((f, i) => L.push(`- ${findingSentence(f, i + 1)}`));
    F.FINDINGS = findings.map((f, i) => findingSentence(f, i + 1));
    if (isColon && g.ti && !findings.some((f) => f.site === 'terminal ileum')) { L.push(`- The terminal ileum${g.tiNormal !== false ? ' appeared normal' : ' was examined'}.`); F.FINDINGS.push(`The terminal ileum${g.tiNormal !== false ? ' appeared normal' : ' was examined'}.`); }
    // organ-by-organ fields (empty when nothing dictated, so the template's default text is used)
    // PLACE records which dictated findings each location field holds, so a finding whose
    // sentence was reworded for its line is not repeated under ADDITIONAL FINDINGS.
    const PLACE = {};
    const mark = (name, pred) => { PLACE[name] = findings.map((f, i) => (pred(f) ? i : -1)).filter((i) => i >= 0); };
    const by = (pred) => findings.filter(pred).map((f) => (f.rule === 'normal' && /^The .+ (was|were) normal$/.test(f.title) ? findingSentence(f).replace(/^The .+? (was|were) normal\./, 'Normal.') : findingSentence(f)));
    if (isColon) {
      F.TERMINAL_ILEUM = by((f) => f.site === 'terminal ileum');
      if (!F.TERMINAL_ILEUM.length && g.ti) F.TERMINAL_ILEUM = [g.tiNormal !== false ? 'Normal.' : 'Examined.'];
      F.RECTUM = by((f) => f.organ === 'rectum' || f.rule === 'hemorrhoids');
      F.COLON = by((f) => f.site !== 'terminal ileum' && f.organ !== 'rectum' && f.rule !== 'hemorrhoids');
      // Segment-by-segment fields
      // Each finding goes on every segment line it names; the line label already gives the location,
      // so "in the sigmoid colon" is dropped from the sentence on the Sigmoid line.
      const segsOf = (f) => {
        if (f.rule === 'hemorrhoids') return ['RECTUM'];
        if (f.site === 'terminal ileum') return [];
        if (/\bpan|throughout|entire colon|whole colon|diffuse/i.test(f.source)) return [];
        const fromText = colonSegs(f.source.replace(/retroflex\w*/ig, ''));
        if (fromText.length) return fromText;
        const fs = f.site ? colonSegs(f.site) : [];
        return fs;
      };
      const lineText = (f, k) => {
        let t = f.rule === 'normal' && !f.interventions.length ? 'Normal.' : findingSentence(f);
        if (segsOf(f).length === 1) t = t.replace(new RegExp(' in the ' + SEG_NAME[k].replace(' colon', '( colon)?') + '(?=[.,])', 'i'), '');
        return t;
      };
      ['CECUM', 'ASCENDING', 'TRANSVERSE', 'DESCENDING', 'SIGMOID', 'RECTUM'].forEach((k) => {
        const inSeg = (f) => segsOf(f).includes(k) && !(f.normal && /remainder|entire|whole/i.test(f.title));
        F[k] = findings.filter(inSeg).map((f) => lineText(f, k));
        mark(k, inSeg);
      });
      F.COLON_GENERAL = by((f) => f.site !== 'terminal ileum' && !segsOf(f).length && /\bpan|throughout|entire colon|whole colon|diffuse/i.test(f.source) && !(f.normal && !f.interventions.length));
      F.COLON_UNSITED = by((f) => f.site !== 'terminal ileum' && !segsOf(f).length && !/\bpan|throughout|entire colon|whole colon|diffuse/i.test(f.source) && !(f.normal && !f.interventions.length));
    } else {
      // Retroflexion view: anything dictated "on retroflexion", hiatal hernia, cardia and fundus
      const isRetro = (f) => /retroflex/i.test(f.source || '') || f.rule === 'hiatal' || ['gastric cardia', 'gastric fundus'].includes(f.site);
      F.RETROFLEXION = by(isRetro);
      const orgOf = (f) => {
        const o = upperOrgans(f.source);
        if (o.length) return o;
        if (f.organ === 'esophagus' || ['esophagitis', 'barrett', 'eoe', 'candida'].includes(f.rule)) return ['ESOPHAGUS'];
        if (f.organ === 'duodenum') return ['DUODENUM'];
        return ['STOMACH'];
      };
      // A finding dictated in two organs ("antrum and duodenal bulb") goes on both lines,
      // and its sentence names every site so neither line reads wrong.
      const allSites = (f) => {
        const hits = [];
        SITES.forEach((st) => {
          if (!['esophagus', 'stomach', 'duodenum'].includes(st.organ)) return;
          const m = f.source.match(st.re);
          if (m && !hits.some((h) => h.name === st.name)) hits.push({ name: st.name, organ: st.organ, at: m.index });
        });
        // "duodenal bulb" makes a bare "duodenum" redundant; keep the dictated order
        return hits.filter((h) => !(h.name === h.organ && hits.some((o) => o !== h && o.organ === h.organ)))
          .sort((a, b) => a.at - b.at).map((h) => h.name);
      };
      const egdText = (f) => {
        const base = by((x) => x === f)[0];
        if (orgOf(f).length < 2 || !f.site) return base;
        const names = allSites(f);
        if (names.length < 2) return base;
        return base.replace('in the ' + f.site, 'in the ' + listNames(names));
      };
      const egdBy = (org) => { const pr = (f) => !isRetro(f) && orgOf(f).includes(org); mark(org, pr); return findings.filter(pr).map(egdText); };
      F.ESOPHAGUS = egdBy('ESOPHAGUS');
      F.STOMACH = egdBy('STOMACH');
      F.DUODENUM = egdBy('DUODENUM');
    }
    if (findings.length && !findings.some((f) => f.normal && /remainder/i.test(f.title)) && findings.some((f) => !f.normal)) L.push('- The remainder of the examined mucosa appeared normal.');
    L.push('');
    L.push('IMPRESSION:');
    const abn = findings.filter((f) => !f.normal || f.rule === 'biopsyOnly' || f.interventions.some((i) => i.kind !== 'clipProphylactic'));
    const impStart = L.length;
    if (isColon && g.incomplete) L.push(`- Incomplete colonoscopy${g.furthest ? ' to the ' + g.furthest : ''}.`);
    if (!abn.length && !g.incomplete) L.push(isColon ? '- Normal colonoscopy' + (g.ti ? ' to the terminal ileum.' : '.') : '- Normal EGD.');
    abn.forEach((f) => L.push(`- ${impressionLine(f)}`));
    if (isColon) {
      const ok = prepAdequate(g);
      if (ok === false) L.push('- Inadequate bowel preparation.');
    }
    F.IMPRESSION = L.slice(impStart).map((x) => x.replace(/^- /, ''));
    F.SPECIMENS = [];
    const specimens = findings.filter((f) => f.specimen);
    if (specimens.length) {
      L.push('');
      L.push('SPECIMENS:');
      specimens.forEach((f, i) => {
        const how = f.interventions.filter((x) => ['snare', 'emr', 'biopsy', 'hotForceps'].includes(x.kind)).map((x) => x.kind === 'biopsy' && !f.polyp ? 'biopsy' : (x.kind === 'biopsy' ? 'cold forceps polypectomy' : x.kind === 'emr' ? 'EMR' : x.label + ' polypectomy')).join(', ');
        const what = f.polyp ? `${cap(f.site || 'colon')}, ${f.polypCount > 1 ? 'polyps' : 'polyp'}` : f.mass ? `${cap(f.site || '')} mass` : cap(f.site || f.title);
        L.push(`- Jar ${i + 1}: ${what} (${how})`); F.SPECIMENS.push(`Jar ${i + 1}: ${what} (${how})`);
      });
    }
    L.push('');
    L.push('RECOMMENDATIONS:');
    F.RECOMMENDATIONS = recommendations(kind, findings, g, ctx);
    F.RECOMMENDATIONS.forEach((r) => L.push(`- ${r}`));

    const codes = codeProcedure(kind, findings, g, ctx);
    const dx = diagnosisCodes(kind, findings, ctx);
    return { kind, text: L.join('\n'), fields: F, placed: PLACE, cpt: codes.lines, cptNotes: codes.notes, icd: dx, findings };
  }

  // =================================================================== ERCP
  const ERCP_TERMS = /\bERCP\b|papilla|ampulla|cholangiogra|pancreatogra|sphincterotom|papillotom|cannulat|\bCBD\b|common bile duct|bile duct|biliary|hepatic duct|pancreatic duct|\bPD\b stent|duodenoscope|balloon sweep|basket|spyglass|cholangioscop|lithotrips|choledocho|cystic duct/i;

  const ERCP_SITES = [
    { re: /right (and|&) left hepatic|bilateral hepatic|both hepatic/i, duct: 'bile', name: 'right and left hepatic ducts' },
    { re: /right hepatic/i, duct: 'bile', name: 'right hepatic duct' },
    { re: /left hepatic/i, duct: 'bile', name: 'left hepatic duct' },
    { re: /hil(ar|um)|bifurcation|klatskin/i, duct: 'bile', name: 'hilum' },
    { re: /common hepatic|\bCHD\b/i, duct: 'bile', name: 'common hepatic duct' },
    { re: /intrahepatic/i, duct: 'bile', name: 'intrahepatic ducts' },
    { re: /cystic duct/i, duct: 'bile', name: 'cystic duct' },
    { re: /distal (CBD|common bile duct|bile duct)/i, duct: 'bile', name: 'distal common bile duct' },
    { re: /(mid|middle) (CBD|common bile duct|bile duct)/i, duct: 'bile', name: 'mid common bile duct' },
    { re: /(proximal) (CBD|common bile duct|bile duct)/i, duct: 'bile', name: 'proximal common bile duct' },
    { re: /\bCBD\b|common bile duct|bile duct|biliary|choledoch/i, duct: 'bile', name: 'common bile duct' },
    { re: /(pancreatic duct|\bPD\b|main duct|duct of wirsung|wirsung)/i, duct: 'pancreatic', name: 'pancreatic duct' },
    { re: /(minor papilla|santorini|dorsal duct)/i, duct: 'pancreatic', name: 'minor papilla / dorsal pancreatic duct' },
    { re: /papilla|ampulla/i, duct: 'papilla', name: 'major papilla' },
  ];
  const ercpSite = (t) => ERCP_SITES.find((s) => s.re.test(t)) || null;

  function ercpInterventions(t) {
    const iv = []; const has = (re) => re.test(t);
    if (has(/sphincterotomy|papillotomy|needle[- ]?knife (sphincterotomy|papillotomy|precut|access|fistulotomy)|precut|pre-cut/i)) iv.push({ kind: 'sphincterotomy', label: ((t.match(/\b(small|medium|moderate|large|generous|limited|wide|extended)\b(?=[^.]{0,20}sphincterotomy)/i) || [])[1] ? t.match(/\b(small|medium|moderate|large|generous|limited|wide|extended)\b(?=[^.]{0,20}sphincterotomy)/i)[1].toLowerCase() + ' ' : '') + (has(/needle|precut|pre-cut/i) ? 'needle-knife precut sphincterotomy' : (has(/pancreatic/i) ? 'pancreatic sphincterotomy' : 'biliary sphincterotomy')) });
    if (has(/lithotrips|\bEHL\b|electrohydraulic|laser/i)) iv.push({ kind: 'lithotripsy', label: has(/mechanical/i) ? 'mechanical lithotripsy' : has(/laser/i) ? 'laser lithotripsy' : has(/EHL|electrohydraulic/i) ? 'electrohydraulic lithotripsy' : 'lithotripsy' });
    if (has(/sweep|basket|extract|cleared|removed|retriev/i) && has(/stone|calcul|sludge|debris|pus|cast|filling defect|clearance|cleared/i) && !has(/no (stones?|sludge|filling defect)/i) && !has(/stent/i))
      iv.push({ kind: 'stoneRemoval', label: has(/basket/i) ? 'basket extraction' : 'balloon sweep extraction' });
    else if (has(/sweep/i) && !has(/stent/i)) iv.push({ kind: 'sweepOnly', label: 'balloon sweep' });
    const exch = has(/exchang|replac/i);
    if (has(/stent/i) && has(/remov|pulled|retriev|snare/i) && !exch) iv.push({ kind: 'stentRemoval', label: 'stent removal' });
    if (has(/stent/i) && exch) { const n = (t.match(/(\d+)\s+(?:\w+\s+){0,3}stents?/i) || [])[1]; iv.push({ kind: 'stentExchange', label: 'stent exchange', n: n ? +n : 1 }); }
    if (has(/stent/i) && has(/plac|insert|deploy|put in|left in|inserted/i) && !exch) {
      const n = (t.match(/(\d+)\s+(?:\w+\s+){0,4}stents/i) || [])[1];
      const fr = (t.match(/(\d+)\s*(?:fr|french)\b/i) || [])[1];
      const len = (t.match(/(\d+)\s*(?:cm|centimet)/i) || [])[1];
      const mm = (t.match(/(\d+)\s*(?:mm|millimet)/i) || [])[1];
      const metal = has(/metal|SEMS|wallstent|covered|uncovered|self[- ]expand/i);
      const type = metal ? `${has(/fully covered|FCSEMS/i) ? 'fully covered ' : has(/uncovered/i) ? 'uncovered ' : has(/covered/i) ? 'covered ' : ''}self-expanding metal stent` : (has(/pigtail/i) ? 'double pigtail plastic stent' : 'plastic stent');
      const dims = metal ? [mm && `${mm} mm`, len && `${len} cm`].filter(Boolean).join(' x ') : [fr && `${fr} Fr`, len && `${len} cm`].filter(Boolean).join(' x ');
      iv.push({ kind: 'stentPlace', label: `${dims ? dims + ' ' : ''}${type}`, n: n ? +n : 1 });
    }
    const dilationDone = has(/sphincteroplasty|\bEPLBD\b|large balloon|hurricane|\bCRE\b|dilating balloon|balloon dilat|dilation balloon|dilated (?:it |the (?:stricture|papilla|ampulla|stenosis|narrowing) )?(?:with|using)|dilation (?:was )?(?:performed|done)|(?:stricture|stenosis|papilla) (?:was )?dilated|dilated (?:serially )?(?:up )?to \d+ ?mm (?:with|using)/i);
    if (dilationDone) {
      const mm = (t.match(/(\d+)\s*(?:mm|millimet)/i) || [])[1];
      iv.push({ kind: 'dilation', label: `${has(/sphincteroplasty|large balloon|EPLBD/i) ? 'large balloon sphincteroplasty' : 'balloon dilation'}${mm ? ' to ' + mm + ' mm' : ''}` });
    }
    if (has(/brush/i)) iv.push({ kind: 'brushing', label: 'brushings for cytology' });
    if (has(/biops/i)) iv.push({ kind: 'biopsy', label: 'biopsies' });
    if (has(/spyglass|cholangioscop|pancreatoscop|direct visuali[sz]ation/i)) iv.push({ kind: 'scopy', label: has(/pancreatoscop/i) ? 'pancreatoscopy' : 'cholangioscopy' });
    if (has(/manometr|pressure measurement/i)) iv.push({ kind: 'manometry', label: 'sphincter of Oddi manometry' });
    if (has(/\bRFA\b|radiofrequency|ablat|photodynamic/i)) iv.push({ kind: 'ablation', label: has(/photodynamic/i) ? 'photodynamic therapy' : 'radiofrequency ablation' });
    if (has(/(foreign body|migrated)/i) && has(/remov|retriev/i) && !has(/stent/i)) iv.push({ kind: 'foreignBody', label: 'foreign body removal' });
    return iv;
  }

  // ERCP finding rules: test, build -> {title, icd}
  const ERCP_RULES = [
    { id: 'failedCannulation', test: (t) => /(unable to|could not|failed( to)?) (cannulat|access)|failed (biliary )?cannulation|unsuccessful cannulation/i.test(t),
      build: () => ({ title: 'Deep cannulation of the intended duct could not be achieved', icd: [] }) },
    { id: 'stones', test: (t) => /stone|calcul|choledocholith|sludge|filling defect|debris/i.test(t) && !/no (stones?|filling defects?|sludge|calcul)/i.test(t),
      build: (t, s) => {
        const sludge = /sludge|debris/i.test(t) && !/stone|calcul|choledocholith/i.test(t);
        const defect = /filling defect/i.test(t) && !/stone|calcul/i.test(t);
        const n = (t.match(/(\d+)\s+(?:(?:large|small|round|faceted|impacted|retained|obstructing|mobile)\s+)?(stones?|filling defects?)/i) || [])[1];
        const lg = t.match(/largest[^\d]{0,12}(\d+(?:\.\d+)?\s*(?:mm|cm|millimet\w*|centimet\w*))/i);
        const sz = lg ? sizeMm(lg[1]) : sizeMm(t.slice(Math.max(0, t.search(/stone|calcul|filling defect/i) - 25)));
        const oneSize = !n && sz && !lg && /\d+\s*(mm|millimet\w*|cm)\s+(\w+\s+)?stone\b/i.test(t);
        const multi = /multiple|several|numerous/i.test(t);
        const what = sludge ? 'sludge' : defect ? `${n && n > 1 ? n + ' filling defects' : multi ? 'multiple filling defects' : 'a filling defect'}` : oneSize ? `${/^(8|11|18|8\d)\b/.test(String(sz.lo)) ? 'an' : 'a'} ${fmtSize(sz)} stone` : `${n ? (n > 1 ? n + ' stones' : 'one stone') : multi ? 'multiple stones' : 'stones'}`;
        const largest = sz && !oneSize && !/stent/i.test(t) && (n > 1 || multi || lg) ? `, the largest ${fmtSize(sz)}` : (sz && !oneSize && !/stent/i.test(t) ? `, ${fmtSize(sz)}` : '');
        const where = s && s.duct !== 'papilla' ? s.name : 'common bile duct';
        const cholangitis = /cholangitis|pus|purulent/i.test(t);
        const obstr = /obstruct|impacted/i.test(t);
        const pd = s && s.duct === 'pancreatic';
        let icd;
        if (pd) icd = [{ code: 'K86.89', desc: 'Other specified diseases of pancreas (pancreatic duct stones; K86.1 if chronic pancreatitis)' }];
        else if (cholangitis) icd = [{ code: obstr ? 'K80.31' : 'K80.30', desc: `Calculus of bile duct with cholangitis, unspecified, ${obstr ? 'with' : 'without'} obstruction` }];
        else icd = [{ code: obstr ? 'K80.51' : 'K80.50', desc: `Calculus of bile duct without cholangitis or cholecystitis, ${obstr ? 'with' : 'without'} obstruction` }];
        if (/pus|purulent/i.test(t)) icd[0].desc += '; pus noted';
        return { title: cap(`${what} in the ${where}${largest}${/pus|purulent/i.test(t) ? ', with purulent bile' : ''}`), icd, stones: !defect };
      } },
    { id: 'stricture', test: (t) => /stricture|stenosis|narrowing/i.test(t),
      build: (t, s) => {
        const len = (t.match(/(\d+(?:\.\d+)?)\s*(?:cm|centimet)\s*(long|length|in length)?/i) || [])[1];
        const malig = /malignan|irregular|shoulder|abrupt|cholangiocarc|pancreatic (head )?(mass|cancer)/i.test(t);
        const where = s ? s.name : 'common bile duct';
        const pd = s && s.duct === 'pancreatic';
        const pap = s && s.duct === 'papilla';
        let icd = pd ? [{ code: 'K86.89', desc: 'Other specified diseases of pancreas (pancreatic duct stricture)' }]
          : pap ? [{ code: 'K83.1', desc: 'Obstruction of bile duct (papillary stenosis; K83.4 for spasm of sphincter of Oddi)' }]
          : [{ code: 'K83.1', desc: 'Obstruction of bile duct (biliary stricture)' }];
        if (malig) icd.push({ code: '(after pathology)', desc: 'If malignant on cytology/pathology, code the cancer first (e.g., C24.0 extrahepatic bile duct, C22.1 intrahepatic, C25.0 pancreatic head).' });
        if (/(post|after)[- ]?(op|chole|cholecystectomy|transplant|anastomo)/i.test(t)) icd.unshift({ code: 'K91.89', desc: 'Other postprocedural complications of digestive system (post-surgical stricture), with K83.1' });
        return { title: cap(`${len ? len + ' cm ' : ''}${malig ? 'malignant-appearing ' : /benign/i.test(t) ? 'benign-appearing ' : ''}stricture of the ${where}`), icd };
      } },
    { id: 'leak', test: (t) => /\bleak|extravasat/i.test(t),
      build: (t, s) => ({ title: cap(`Contrast extravasation (bile leak) from the ${/cystic/i.test(t) ? 'cystic duct stump' : /luschka/i.test(t) ? 'duct of Luschka' : s ? s.name : 'biliary tree'}`), icd: [{ code: 'K91.89', desc: 'Other postprocedural complications of digestive system (post-cholecystectomy bile leak; add K83.8 per coder)' }] }) },
    { id: 'dilatedDuct', test: (t) => /dilat/i.test(t) && /(duct|CBD|intrahepatic|biliary tree)/i.test(t) && !/(dilated with|dilation was|balloon dilat|dilated to \d+ ?mm with)/i.test(t),
      build: (t, s) => { const m = t.match(/dilat\w*\s+(?:the\s+)?(extrahepatic|intrahepatic|common hepatic|pancreatic)\b/i); if (m) s = { name: m[1].toLowerCase() === 'pancreatic' ? 'pancreatic duct' : m[1].toLowerCase() + (/hepatic$/i.test(m[1]) && !/common/i.test(m[1]) ? ' bile ducts' : ' duct'), duct: /pancreatic/i.test(m[1]) ? 'pancreatic' : 'bile' };
        const sz = sizeMm(t); return { title: cap(`${/mild/i.test(t) ? 'Mildly ' : /marked|severe/i.test(t) ? 'Markedly ' : ''}dilated ${s && s.duct !== 'papilla' ? s.name : 'common bile duct'}${sz ? ', measuring up to ' + fmtSize(sz) : ''}`), icd: [{ code: s && s.duct === 'pancreatic' ? 'K86.89' : 'K83.8', desc: s && s.duct === 'pancreatic' ? 'Other specified diseases of pancreas (dilated pancreatic duct)' : 'Other specified diseases of biliary tract (dilated bile duct) — usually omit when the cause is coded' }] }; } },
    { id: 'diverticulum', test: (t) => /diverticul/i.test(t),
      build: () => ({ title: 'Periampullary diverticulum', icd: [{ code: 'K57.10', desc: 'Diverticulosis of small intestine without perforation or abscess without bleeding' }] }) },
    { id: 'ampMass', test: (t) => /(ampullary|papillary) (mass|adenoma|lesion|tumou?r)|(mass|adenoma) (of|at|in) the (ampulla|papilla)|bulging papilla/i.test(t),
      build: (t) => ({ title: /bulging/i.test(t) ? 'Bulging major papilla' : 'Ampullary mass/lesion', icd: /bulging/i.test(t) ? [] : [{ code: '(after pathology)', desc: 'Code after pathology (D13.5 benign neoplasm of extrahepatic bile ducts/ampulla, or C24.1 malignant neoplasm of ampulla of Vater).' }] }) },
    { id: 'divisum', test: (t) => /divisum/i.test(t), build: () => ({ title: 'Pancreas divisum', icd: [{ code: 'Q45.3', desc: 'Other congenital malformations of pancreas and pancreatic duct (pancreas divisum)' }] }) },
    { id: 'chronicPanc', test: (t) => /chronic pancreatitis|ductal irregularit|side[- ]branch ectasia|cambridge/i.test(t),
      build: (t) => ({ title: cap(`Pancreatic duct changes consistent with chronic pancreatitis${(t.match(/cambridge\s*(?:grade|class)?\s*(\d)/i) || [])[1] ? ' (Cambridge ' + t.match(/cambridge\s*(?:grade|class)?\s*(\d)/i)[1] + ')' : ''}`), icd: [{ code: 'K86.1', desc: 'Other chronic pancreatitis (K86.0 if alcohol-induced)' }] }) },
    { id: 'pneumobilia', test: (t) => /pneumobilia/i.test(t), build: () => ({ title: 'Pneumobilia', icd: [] }) },
    { id: 'stentInSitu', test: (t) => /stent/i.test(t) && /(in place|in situ|previously placed|existing|indwelling|occluded|migrat)/i.test(t),
      build: (t, s) => ({ title: cap(`${/occlu|clog/i.test(t) ? 'Occluded ' : /migrat/i.test(t) ? 'Migrated ' : 'Previously placed '}${/metal|SEMS/i.test(t) ? 'metal' : 'plastic'} stent in the ${s && s.duct !== 'papilla' ? s.name : 'common bile duct'}`), icd: /occlu|clog|migrat/i.test(t) ? [{ code: 'T85.520A', desc: 'Displacement of bile duct prosthesis, initial encounter (use T85.590A for obstruction/other mechanical complication) — confirm with coder' }] : [] }) },
    { id: 'normal', test: (t) => /normal|unremarkable|no (stones?|filling defects?|leak|stricture)/i.test(t),
      build: (t, s) => {
        if (/cholangiogra/i.test(t) || (s && s.duct === 'bile')) return { title: `The ${s && s.duct === 'bile' && s.name !== 'common bile duct' ? s.name : 'cholangiogram'} was normal${/no (stones?|filling defects?)/i.test(t) ? ', with no filling defects' : ''}`, normal: true, icd: [] };
        if (/pancreatogra/i.test(t) || (s && s.duct === 'pancreatic')) return { title: 'The pancreatogram was normal', normal: true, icd: [] };
        if (s && s.duct === 'papilla') return { title: 'The major papilla appeared normal', normal: true, icd: [] };
        return { title: 'Normal findings', normal: true, icd: [] };
      } },
  ];

  function parseErcp(text) {
    const segs = segment(text);
    const g = { warnings: [], unparsed: [] };
    const findings = [];
    let carry = null;
    segs.forEach((seg) => {
      let used = false;
      if (/(deep )?(biliary|bile duct|CBD|pancreatic|PD)?\s*cannulat(ed|ion)[^.]*(achiev|obtain|success|easily|using|with|over)|(selectively|deeply) cannulated/i.test(seg) && !/(unable|could not|failed)/i.test(seg)) {
        g.cannulation = seg.replace(/\.$/, ''); used = true;
      }
      if (/pancreatic duct was (inadvertently )?(cannulated|injected)|PD (wire|injection)|wire (entered|went into) the (PD|pancreatic)/i.test(seg)) { g.pdAccess = true; }
      if (/pancreatogra\w* (was )?not (obtained|performed)|(PD|pancreatic duct) (was )?not (injected|cannulated|opacified)/i.test(seg)) { g.noPancreatogram = true; return; }
      if (/indomethacin|rectal NSAID/i.test(seg)) { g.indomethacin = true; used = true; }
      let m = seg.match(/fluoro(?:scopy)?(?: time)?[^\d]{0,12}(\d+(?:\.\d+)?)\s*(min|minutes|sec|seconds)?/i);
      if (m) { g.fluoro = `${m[1]} ${/sec/i.test(m[2] || '') ? 'seconds' : 'minutes'}`; used = true; }
      if (/(duodenoscope|scope) (was )?(advanced|passed|inserted)/i.test(seg)) used = true;
      if (/(prone|supine|left lateral)/i.test(seg) && /position/i.test(seg)) { g.position = (seg.match(/prone|supine|left lateral/i) || [])[0]; used = true; }
      if (/(propofol|general anesthesia|MAC|intubat(ed|ion) for airway|endotracheal)/i.test(seg) && !ercpSite(seg)) { g.sedation = seg; used = true; }
      const s = ercpSite(seg);
      const rule = ERCP_RULES.find((r) => r.test(seg));
      const iv = ercpInterventions(seg);
      if (rule && rule.id === 'failedCannulation') g.failed = true;
      if (!rule && !iv.length) {
        if (s && seg.split(/\s+/).length <= 5) { carry = s; return; }
        if (!used) g.unparsed.push(seg);
        return;
      }
      const site = s || carry;
      // Re-mention of stones with only a removal step -> attach to the earlier stone finding
      if (rule && rule.id === 'stones' && iv.length && !/\d+\s+(stones?)|largest|\d+\s*mm/i.test(seg)) {
        const prev = [...findings].reverse().find((x) => x.rule === 'stones');
        if (prev) { prev.interventions.push(...iv); prev.source += ' ' + seg; return; }
      }
      let rules = ERCP_RULES.filter((r) => r.test(seg) && r.id !== 'normal' && r.id !== 'failedCannulation');
      if (!rules.length) rules = rule ? [rule] : [];
      if (rules.length > 1) rules = ['stones', 'stricture', 'leak', 'ampMass', 'divisum', 'chronicPanc', 'stentInSitu', 'diverticulum', 'dilatedDuct', 'pneumobilia'].map((id) => rules.find((r) => r.id === id)).filter(Boolean);
      if (!rules.length) rules = [null];
      rules.forEach((rl, k) => {
        const f = rl ? rl.build(seg, site) : { title: '', icd: [] };
        f.rule = rl ? rl.id : 'procedureOnly';
        f.site = site ? site.name : null; f.duct = site ? site.duct : null;
        f.interventions = k === 0 ? iv : []; f.source = seg;
        if (!rl) f.title = cap(iv.map((i) => i.label).join(' and ') + (site ? ` of the ${site.name}` : ''));
        f.specimen = f.interventions.some((i) => ['brushing', 'biopsy'].includes(i.kind));
        findings.push(f);
      });
      if (site) carry = site;
    });
    return { findings, global: g, segments: segs };
  }

  const ERCP_CPT = {
    stentPlace: { code: '43274', desc: 'ERCP with placement of endoscopic stent into biliary or pancreatic duct, including pre-/post-dilation and guide wire passage, when performed, including sphincterotomy, when performed, each stent', rank: 10 },
    stentExchange: { code: '43276', desc: 'ERCP with removal and exchange of stent(s), biliary or pancreatic duct, including pre-/post-dilation, guide wire passage and sphincterotomy when performed, each stent exchanged', rank: 9 },
    ablation: { code: '43278', desc: 'ERCP with ablation of tumor(s), polyp(s) or other lesion(s), including pre-/post-dilation and guide wire passage, when performed', rank: 8 },
    dilation: { code: '43277', desc: 'ERCP with transendoscopic balloon dilation of biliary/pancreatic duct(s) or of ampulla (sphincteroplasty), including sphincterotomy when performed, each duct', rank: 7 },
    lithotripsy: { code: '43265', desc: 'ERCP with destruction of calculi, any method (e.g., mechanical, electrohydraulic, lithotripsy)', rank: 6 },
    stoneRemoval: { code: '43264', desc: 'ERCP with removal of calculi/debris from biliary/pancreatic duct(s)', rank: 5 },
    sphincterotomy: { code: '43262', desc: 'ERCP with sphincterotomy/papillotomy', rank: 4 },
    manometry: { code: '43263', desc: 'ERCP with pressure measurement of sphincter of Oddi', rank: 3 },
    stentRemoval: { code: '43275', desc: 'ERCP with removal of foreign body(s) or stent(s) from biliary/pancreatic duct(s)', rank: 3 },
    foreignBody: { code: '43275', desc: 'ERCP with removal of foreign body(s) or stent(s) from biliary/pancreatic duct(s)', rank: 3 },
    biopsy: { code: '43261', desc: 'ERCP with biopsy, single or multiple', rank: 2 },
  };

  function codeErcp(findings, g) {
    const notes = [];
    const lines = [];
    const all = []; // {kind, duct, n, idx}
    findings.forEach((f, idx) => f.interventions.forEach((i) => all.push({ kind: i.kind, duct: f.duct || 'bile', n: i.n || 1, idx })));
    const kinds = new Set(all.map((x) => x.kind));
    const ductsOf = (k) => new Set(all.filter((x) => x.kind === k).map((x) => x.duct === 'papilla' ? 'bile' : x.duct));

    if (g.failed && !all.length) {
      lines.push({ code: '43235', desc: 'EGD, diagnostic (failed cannulation: no contrast injected into a duct, so the service is not an ERCP)', mods: [] });
      notes.push('Failed cannulation with no ductal contrast injection and no other biliary/pancreatic procedure is reported as EGD (43235), per CPT guidance. If contrast reached a duct, report 43260 with modifier 52 or 53 instead.');
      return { lines, notes };
    }

    // Stents: one line per stent
    const stentPl = all.filter((x) => x.kind === 'stentPlace');
    let stentCount = 0;
    stentPl.forEach((x) => { for (let i = 0; i < x.n; i++) { lines.push({ code: '43274', desc: ERCP_CPT.stentPlace.desc, mods: stentCount > 0 ? ['59'] : [], note: x.duct === 'pancreatic' ? 'pancreatic duct' : 'bile duct' }); stentCount++; } });
    if (stentCount > 1) notes.push(`${stentCount} stents placed: 43274 is reported once per stent, with modifier 59 (or XS/XU per payer) on each additional stent.`);
    const stentEx = all.filter((x) => x.kind === 'stentExchange');
    let exCount = 0;
    stentEx.forEach((x) => { for (let i = 0; i < x.n; i++) { lines.push({ code: '43276', desc: ERCP_CPT.stentExchange.desc, mods: exCount > 0 ? ['76 or 59'] : [], note: x.duct }); exCount++; } });

    const stentDucts = new Set([...stentPl, ...stentEx].map((x) => x.duct === 'papilla' ? 'bile' : x.duct));
    // Sphincterotomy is included in 43274/43276/43277 for the same duct
    if (kinds.has('sphincterotomy')) {
      const sDucts = ductsOf('sphincterotomy');
      const pdSphx = all.some((x) => x.kind === 'sphincterotomy') && findings.some((f) => f.interventions.some((i) => i.kind === 'sphincterotomy' && /pancreatic/.test(i.label)));
      const sphDuct = pdSphx ? 'pancreatic' : 'bile';
      if (stentDucts.has(sphDuct) || ductsOf('dilation').has(sphDuct)) notes.push('Sphincterotomy is included in the stent (43274/43276) or dilation (43277) code for the same duct, so 43262 is not reported separately. If the sphincterotomy was for a different duct or a separate reason (e.g., stone extraction), 43262 with modifier 59 may apply.');
      else lines.push({ code: '43262', desc: ERCP_CPT.sphincterotomy.desc, mods: [] });
      void sDucts;
    }
    // Dilation per duct, not with stent in same duct
    if (kinds.has('dilation')) {
      const dDucts = [...ductsOf('dilation')];
      dDucts.forEach((d, i) => {
        if (stentDucts.has(d)) { notes.push(`Balloon dilation of the ${d === 'pancreatic' ? 'pancreatic' : 'bile'} duct is included in the stent code for that duct (43277 not reported).`); return; }
        lines.push({ code: '43277', desc: ERCP_CPT.dilation.desc, mods: i > 0 ? ['59'] : [] });
      });
    }
    if (kinds.has('lithotripsy')) {
      lines.push({ code: '43265', desc: ERCP_CPT.lithotripsy.desc, mods: [] });
      if (kinds.has('stoneRemoval')) notes.push('Stone destruction (43265) includes removal of the fragments; 43264 is not reported with 43265.');
    } else if (kinds.has('stoneRemoval')) lines.push({ code: '43264', desc: ERCP_CPT.stoneRemoval.desc, mods: [] });
    if (kinds.has('sweepOnly') && !kinds.has('stoneRemoval') && !kinds.has('lithotripsy')) notes.push('Balloon sweep without stones or debris found: 43264 is not reportable.');
    if (kinds.has('ablation')) lines.push({ code: '43278', desc: ERCP_CPT.ablation.desc, mods: [] });
    if (kinds.has('stentRemoval') || kinds.has('foreignBody')) {
      lines.push({ code: '43275', desc: ERCP_CPT.stentRemoval.desc, mods: [] });
      notes.push('43275 is reported once per session regardless of how many stents are removed. If a stent is removed and replaced in the same duct, use 43276 (exchange) instead.');
    }
    if (kinds.has('manometry')) lines.push({ code: '43263', desc: ERCP_CPT.manometry.desc, mods: [] });
    if (kinds.has('biopsy')) lines.push({ code: '43261', desc: ERCP_CPT.biopsy.desc, mods: [] });
    if (!lines.length) lines.push({ code: '43260', desc: 'ERCP, diagnostic, including collection of specimen(s) by brushing or washing, when performed', mods: [] });
    if (kinds.has('scopy')) lines.push({ code: '+43273', desc: 'Endoscopic cholangioscopy and/or pancreatoscopy (add-on; report once per session)', mods: [] });
    if (kinds.has('brushing') && lines.some((l) => l.code !== '43260')) notes.push('Brushings are included in every ERCP code; no separate code.');

    // order by rank (43274 lines stay grouped first)
    const rank = (c) => ({ '43274': 10, '43276': 9, '43278': 8, '43277': 7, '43265': 6, '43264': 5, '43262': 4, '43263': 3, '43275': 3, '43261': 2, '43260': 1, '+43273': 0, '43235': 1 }[c] || 0);
    lines.sort((a, b) => rank(b.code) - rank(a.code));
    // Distinct procedures after the first family member: multiple endoscopy rule applies automatically
    if (lines.filter((l) => !l.code.startsWith('+')).length > 1) notes.push('Multiple ERCP codes: Medicare applies the multiple-endoscopy rule (43260 base) automatically. Use 59/XS/XU only where NCCI edits bundle two codes done on separate ducts or lesions.');
    notes.push('Radiology: fluoroscopy (76000) is not separately reportable. If you, not a radiologist, interpret the cholangiogram/pancreatogram and document a separate interpretation, add 74328 (biliary), 74329 (pancreatic) or 74330 (both) with modifier 26 in a facility.');
    return { lines, notes };
  }

  const ERCP_INDICATIONS = [
    { id: 'choledo', label: 'Choledocholithiasis (known/suspected)', icd: [{ code: 'K80.50', desc: 'Calculus of bile duct without cholangitis or cholecystitis without obstruction (refine)' }] },
    { id: 'cholangitis', label: 'Acute cholangitis', icd: [{ code: 'K83.09', desc: 'Other cholangitis (use K80.3x when stones are the cause)' }] },
    { id: 'biliary_panc', label: 'Gallstone pancreatitis', icd: [{ code: 'K85.10', desc: 'Biliary acute pancreatitis without necrosis or infection' }] },
    { id: 'jaundice', label: 'Obstructive jaundice', icd: [{ code: 'R17', desc: 'Unspecified jaundice' }] },
    { id: 'lfts', label: 'Abnormal liver tests', icd: [{ code: 'R79.89', desc: 'Other specified abnormal findings of blood chemistry (or R74.01 transaminases / R74.8 enzymes)' }] },
    { id: 'imaging', label: 'Dilated duct / abnormal imaging', icd: [{ code: 'R93.2', desc: 'Abnormal findings on diagnostic imaging of liver and biliary tract' }] },
    { id: 'stricture', label: 'Biliary stricture', icd: [{ code: 'K83.1', desc: 'Obstruction of bile duct' }] },
    { id: 'panc_mass', label: 'Pancreatic mass / suspected malignancy', icd: [{ code: 'K86.89', desc: 'Other specified diseases of pancreas (use C25.x if confirmed)' }] },
    { id: 'leak', label: 'Bile leak (post-cholecystectomy)', icd: [{ code: 'K91.89', desc: 'Other postprocedural complications of digestive system' }] },
    { id: 'stent', label: 'Stent exchange / removal', icd: [{ code: 'Z46.59', desc: 'Encounter for fitting and adjustment of other gastrointestinal appliance and device' }] },
    { id: 'psc', label: 'Primary sclerosing cholangitis', icd: [{ code: 'K83.01', desc: 'Primary sclerosing cholangitis' }] },
    { id: 'sod', label: 'Recurrent pancreatitis / sphincter of Oddi dysfunction', icd: [{ code: 'K83.4', desc: 'Spasm of sphincter of Oddi (or K85.x / K86.1 for pancreatitis)' }] },
    { id: 'other', label: 'Other (type below)', icd: [] },
  ];
  INDICATIONS.ercp = ERCP_INDICATIONS;

  function ercpSentence(f) {
    let s = f.rule === 'procedureOnly' ? '' : f.title + '.';
    const v = f.interventions.map((i) => {
      switch (i.kind) {
        case 'sphincterotomy': return `${/^[aeiou]/i.test(i.label) ? 'An' : 'A'} ${i.label} was performed${/(\d+)\s*mm/.test(f.source) && !/dilat|stent/i.test(f.source) ? '' : ''}${/no (immediate )?bleed/i.test(f.source) ? ', with no bleeding' : /bleed/i.test(f.source) ? '' : ''}`;
        case 'stoneRemoval': return `${/complete|cleared|clearance|all stones/i.test(f.source) ? 'The duct was cleared with' : 'Stones/debris were removed with'} ${i.label}`;
        case 'sweepOnly': return 'A balloon sweep was performed';
        case 'lithotripsy': return `${cap(i.label)} was performed to fragment the stone(s)`;
        case 'stentPlace': return `${i.n > 1 ? i.n + ' ' : 'A '}${i.label}${i.n > 1 ? 's were' : ' was'} placed${f.site ? ' into the ' + f.site : ''}${/good (drainage|flow)|drained|drainage of/i.test(f.source) ? ', with good drainage of bile and contrast' : ''}`;
        case 'stentExchange': return `The existing stent was removed and exchanged${i.n > 1 ? ' (' + i.n + ' stents)' : ''}`;
        case 'stentRemoval': return 'The existing stent was removed';
        case 'dilation': return `${cap(i.label)} was performed`;
        case 'brushing': return 'Brushings were obtained for cytology';
        case 'biopsy': return 'Biopsies were obtained for histology';
        case 'scopy': return `${cap(i.label)} was performed`;
        case 'manometry': return 'Sphincter of Oddi manometry was performed';
        case 'ablation': return `${cap(i.label)} was performed`;
        default: return cap(i.label);
      }
    });
    if (v.length) s += (s ? ' ' : '') + v.join('. ') + '.';
    if (/bleed/i.test(f.source) && /(epinephrine|clip|cautery|coag|balloon tamponade)/i.test(f.source)) s += ' Post-sphincterotomy bleeding was treated endoscopically.';
    return s.trim();
  }

  function buildErcp(parsed, ctx) {
    const { findings, global: g } = parsed;
    const ind = ctx.indication;
    const L = [];
    const F = { PROCEDURE: 'ENDOSCOPIC RETROGRADE CHOLANGIOPANCREATOGRAPHY (ERCP)', INDICATION: [ind && ind.id !== 'other' ? ind.label : null, ctx.indicationOther].filter(Boolean).join('; ') };
    F.CANNULATION = g.failed ? 'Cannulation of the intended duct could not be achieved.' : g.cannulation ? cap(g.cannulation) + '.' : '';
    F.FLUORO = g.fluoro || '';
    F.POSITION = g.position ? g.position.toLowerCase() : '';
    L.push('PROCEDURE: ENDOSCOPIC RETROGRADE CHOLANGIOPANCREATOGRAPHY (ERCP)');
    L.push(`INDICATION: ${[ind && ind.id !== 'other' ? ind.label : null, ctx.indicationOther].filter(Boolean).join('; ') || '[not selected]'}`);
    L.push('');
    L.push('DESCRIPTION OF PROCEDURE:');
    let d = `After the risks (including post-ERCP pancreatitis, bleeding, perforation and infection), benefits and alternatives were explained and informed consent was obtained, the patient was placed in the ${g.position ? g.position.toLowerCase() : 'prone'} position. The duodenoscope was passed through the mouth and advanced to the second portion of the duodenum, and the major papilla was identified.`;
    if (g.failed) d += ' Cannulation of the intended duct was attempted but could not be achieved.';
    else if (g.cannulation) d += ` ${cap(g.cannulation)}.`;
    else d += ' Deep cannulation of the [duct not dictated] was achieved [technique not dictated].';
    d += ' Contrast was injected under fluoroscopic guidance.';
    L.push(d); F.DESCRIPTION = d;
    if (g.noPancreatogram) L.push('The pancreatic duct was not injected.');
    if (g.fluoro) L.push(`Fluoroscopy time: ${g.fluoro}.`);
    if (g.indomethacin) L.push('Rectal indomethacin was given for post-ERCP pancreatitis prophylaxis.');
    L.push('The patient tolerated the procedure well. There were no immediate complications.');
    L.push('');
    L.push('FINDINGS:');
    if (!findings.length) L.push('- [No findings dictated]');
    findings.forEach((f) => L.push(`- ${ercpSentence(f)}`));
    F.FINDINGS = findings.map(ercpSentence);
    const isPap = (f) => f.duct === 'papilla' || ['diverticulum', 'ampMass'].includes(f.rule) || (f.rule === 'procedureOnly' && f.interventions.every((i) => i.kind === 'sphincterotomy' || i.kind === 'dilation') && f.duct !== 'pancreatic');
    F.PAPILLA = findings.filter(isPap).map(ercpSentence);
    F.PANCREATIC_DUCT = findings.filter((f) => !isPap(f) && (f.duct === 'pancreatic' || ['divisum', 'chronicPanc'].includes(f.rule))).map(ercpSentence);
    if (!F.PANCREATIC_DUCT.length && g.noPancreatogram) F.PANCREATIC_DUCT = ['Not injected.'];
    F.BILE_DUCT = findings.filter((f) => !isPap(f) && !(f.duct === 'pancreatic' || ['divisum', 'chronicPanc'].includes(f.rule))).map(ercpSentence);
    L.push('');
    L.push('IMPRESSION:');
    const abn = findings.filter((f) => !f.normal || f.interventions.length);
    abn.forEach((f) => {
      const done = f.interventions.map((i) => ({ sphincterotomy: 'sphincterotomy performed', stoneRemoval: 'stones removed', lithotripsy: 'lithotripsy performed', stentPlace: 'stent placed', stentExchange: 'stent exchanged', stentRemoval: 'stent removed', dilation: 'dilated', brushing: 'brushed', biopsy: 'biopsied', scopy: i.label + ' performed', ablation: 'ablated', manometry: 'manometry performed' }[i.kind])).filter(Boolean);
      const title = f.rule === 'procedureOnly' ? ercpSentence(f).replace(/\.$/, '') : f.title + (done.length ? '; ' + uniqBy(done, (x) => x).join(', ') : '');
      L.push(`- ${title}.`);
    });
    if (!abn.length && !g.failed) L.push('- Normal ERCP.');
    F.IMPRESSION = L.slice(L.lastIndexOf('IMPRESSION:') + 1).map((x) => x.replace(/^- /, ''));
    const spec = findings.filter((f) => f.specimen);
    if (spec.length) {
      L.push(''); L.push('SPECIMENS:');
      spec.forEach((f, i) => L.push(`- Jar ${i + 1}: ${cap(f.site || 'bile duct')} (${f.interventions.filter((x) => ['brushing', 'biopsy'].includes(x.kind)).map((x) => x.kind === 'brushing' ? 'brushings for cytology' : 'biopsy').join(', ')})`));
      F.SPECIMENS = L.slice(L.lastIndexOf('SPECIMENS:') + 1).map((x) => x.replace(/^- /, ''));
    }
    L.push(''); L.push('RECOMMENDATIONS:');
    const rec = ['Observe for post-ERCP pancreatitis, bleeding, perforation and cholangitis; return to the recovery area.'];
    rec.push(findings.some((f) => f.interventions.length) ? 'Clear liquid diet today, advance as tolerated if no abdominal pain.' : 'Resume previous diet.');
    if (findings.some((f) => f.interventions.some((i) => i.kind === 'sphincterotomy'))) rec.push('Avoid anticoagulants/antiplatelets for a period after sphincterotomy as directed (resume per bleeding risk).');
    if (findings.some((f) => f.interventions.some((i) => i.kind === 'stentPlace' && /plastic|pigtail/i.test(i.label)))) rec.push('Repeat ERCP for stent removal or exchange in approximately 8 to 12 weeks (plastic stent).');
    if (findings.some((f) => f.interventions.some((i) => i.kind === 'stentPlace' && /metal/i.test(i.label)))) rec.push('Follow liver tests; plan for metal stent removal or exchange as clinically indicated.');
    if (findings.some((f) => f.stones) && ctx.indication && ['choledo', 'biliary_panc', 'cholangitis'].includes(ctx.indication.id)) rec.push('Surgical referral for cholecystectomy if the gallbladder is in place.');
    if (spec.length) rec.push('Await cytology/pathology results.');
    if (findings.some((f) => f.rule === 'stones' && !f.interventions.some((i) => ['stoneRemoval', 'lithotripsy'].includes(i.kind)))) rec.push('Plan repeat ERCP for stone clearance.');
    if (g.failed) rec.push('Consider repeat ERCP, EUS-guided or percutaneous drainage as appropriate.');
    rec.push('Return to the referring physician.');
    rec.forEach((r) => L.push(`- ${r}`));
    F.RECOMMENDATIONS = rec; F.SPECIMENS = F.SPECIMENS || [];
    if (g.indomethacin) F.INDOMETHACIN = 'Rectal indomethacin was given for post-ERCP pancreatitis prophylaxis.';

    const codes = codeErcp(findings, g);
    const fCodes = [];
    findings.forEach((f) => (f.icd || []).forEach((c) => fCodes.push(Object.assign({ from: f.title }, c))));
    const indCodes = (ind ? ind.icd : []).map((c) => Object.assign({ from: 'Indication' }, c));
    if (ctx.indicationOther) indCodes.push({ code: '(code)', desc: `Indication: ${ctx.indicationOther}`, from: 'Indication' });
    const icd = uniqBy(fCodes.concat(indCodes), (c) => (/^\(/.test(c.code) ? c.desc : c.code));
    return { kind: 'ercp', text: L.join('\n'), fields: F, cpt: codes.lines, cptNotes: codes.notes, icd, findings };
  }

  // ============================================================== TEMPLATES
  // Syntax:  {{FIELD}}  {{FIELD|text used when nothing was dictated}}
  //          {{FIELD#}} numbered list   [[ ... ]] block dropped when a field inside is empty
  // A list field on its own line becomes "- item" lines; after other text on a line it is joined inline.
  const FIELD_HELP = {
    common: [['PATIENT', 'Patient name'], ['MRN', 'MRN'], ['DATE', 'Date of service'], ['ENDOSCOPIST', 'Endoscopist'], ['REFERRING', 'Referring physician'], ['SEDATION', 'Sedation'], ['INDICATION', 'Indication(s)'], ['PROCEDURE', 'Procedure name'], ['DESCRIPTION', 'Built procedure narrative'], ['FINDINGS', 'All findings (list)'], ['IMPRESSION', 'Impression (list)'], ['SPECIMENS', 'Specimen jars (list)'], ['RECOMMENDATIONS', 'Suggested recommendations (list)'], ['CPT', 'Suggested CPT codes'], ['ICD', 'Suggested ICD-10 codes']],
    egd: [['EXTENT', 'Extent reached'], ['ESOPHAGUS', 'Esophagus findings'], ['STOMACH', 'Stomach findings'], ['DUODENUM', 'Duodenum findings'], ['RETROFLEXION', 'Retroflexion findings (hiatal hernia, cardia, fundus)']],
    colonoscopy: [['CECUM', 'Cecum'], ['ASCENDING', 'Ascending colon'], ['TRANSVERSE', 'Transverse colon (incl. flexures)'], ['DESCENDING', 'Descending colon'], ['SIGMOID', 'Sigmoid'], ['RECTUM', 'Rectum / anus'], ['COLON_GENERAL', 'Whole-colon findings'], ['COLON_UNSITED', 'Findings with no location dictated'], ['EXTENT', 'Extent reached'], ['PREP', 'Prep sentence'], ['PREP_SCORE', 'Prep score'], ['WITHDRAWAL', 'Withdrawal time'], ['TERMINAL_ILEUM', 'Terminal ileum findings'], ['COLON', 'Colon findings'], ['RECTUM', 'Rectum / anal findings']],
    ercp: [['CANNULATION', 'Cannulation'], ['FLUORO', 'Fluoroscopy time'], ['INDOMETHACIN', 'Indomethacin sentence'], ['PAPILLA', 'Papilla / sphincterotomy'], ['BILE_DUCT', 'Bile duct findings'], ['PANCREATIC_DUCT', 'Pancreatic duct findings']],
  };

  const HEAD = `Patient: {{PATIENT|________}}   MRN: {{MRN|________}}
Date of service: {{DATE}}
Endoscopist: {{ENDOSCOPIST|________}}
[[Referring physician: {{REFERRING}}
]][[Sedation: {{SEDATION}}
]]`;

  const TEMPLATES = {
    egd: {
      'Default': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
Esophagus: {{ESOPHAGUS|Normal.}}
Stomach: {{STOMACH|Normal.}}
Duodenum: {{DUODENUM|Normal.}}
Retroflexion: {{RETROFLEXION|Normal.}}

IMPRESSION:
{{IMPRESSION#}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
      'Standard': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
{{FINDINGS|The esophagus, stomach and duodenum appeared normal.}}

IMPRESSION:
{{IMPRESSION}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
      'Organ by organ': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
Esophagus: {{ESOPHAGUS|Normal mucosa. The Z-line was regular.}}
Stomach: {{STOMACH|Normal mucosa on forward view and retroflexion.}}
Duodenum: {{DUODENUM|Normal bulb and second portion.}}

IMPRESSION:
{{IMPRESSION#}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
    },
    colonoscopy: {
      'Default': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}
Extent: {{EXTENT|________}}   Prep: {{PREP_SCORE|________}}   Withdrawal time: {{WITHDRAWAL|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
[[Terminal ileum: {{TERMINAL_ILEUM}}
]]Cecum: {{CECUM|Normal.}}
Ascending colon: {{ASCENDING|Normal.}}
Transverse colon: {{TRANSVERSE|Normal.}}
Descending colon: {{DESCENDING|Normal.}}
Sigmoid: {{SIGMOID|Normal.}}
Rectum: {{RECTUM|Normal.}}
[[Throughout the colon: {{COLON_GENERAL}}
]][[Location not dictated: {{COLON_UNSITED}}
]]
IMPRESSION:
{{IMPRESSION#}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
      'Standard': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
{{PREP}}
[[Withdrawal time was {{WITHDRAWAL}}.
]]The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
{{FINDINGS|The entire examined colon appeared normal.}}

IMPRESSION:
{{IMPRESSION}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
      'Organ by organ': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}
Extent: {{EXTENT|________}}   Prep: {{PREP_SCORE|________}}   Withdrawal time: {{WITHDRAWAL|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
Terminal ileum: {{TERMINAL_ILEUM|Not examined.}}
Colon: {{COLON|Normal mucosa throughout. No polyps, masses or diverticula.}}
Rectum: {{RECTUM|Normal on forward view and retroflexion.}}

IMPRESSION:
{{IMPRESSION#}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
    },
    ercp: {
      'Standard': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
[[Fluoroscopy time: {{FLUORO}}.
]][[{{INDOMETHACIN}}
]]The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
{{FINDINGS}}

IMPRESSION:
{{IMPRESSION}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
      'By structure': `${HEAD}
PROCEDURE: {{PROCEDURE}}
INDICATION: {{INDICATION|________}}
Fluoroscopy time: {{FLUORO|________}}

DESCRIPTION OF PROCEDURE:
{{DESCRIPTION}}
[[{{INDOMETHACIN}}
]]The patient tolerated the procedure well. There were no immediate complications.

FINDINGS:
Papilla: {{PAPILLA|Normal-appearing major papilla.}}
Cholangiogram: {{BILE_DUCT|Normal caliber bile ducts without filling defects or strictures.}}
Pancreatogram: {{PANCREATIC_DUCT|Not obtained.}}

IMPRESSION:
{{IMPRESSION#}}
[[
SPECIMENS:
{{SPECIMENS}}
]]
RECOMMENDATIONS:
{{RECOMMENDATIONS}}`,
    },
  };

  function fieldEmpty(v) { return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length); }

  function renderTemplate(tpl, F) {
    const TOKEN = /\{\{\s*([A-Z_]+)\s*([#~]?)\s*(?:\|([^}]*))?\}\}/g;
    // optional blocks first
    let out = tpl.replace(/\[\[([\s\S]*?)\]\]/g, (m, body) => {
      let drop = false;
      body.replace(TOKEN, (t, name, mod, def) => { if (fieldEmpty(F[name]) && def === undefined) drop = true; return t; });
      return drop ? '' : body;
    });
    const unknown = [];
    const used = [];
    out = out.split('\n').map((line) => line.replace(TOKEN, (t, name, mod, def, offset) => {
      if (!(name in F)) { unknown.push(name); return def !== undefined ? def : `[${name}?]`; }
      const v = F[name];
      if (fieldEmpty(v)) return def !== undefined ? def : '';
      used.push(name);
      if (!Array.isArray(v)) return String(v);
      const inline = line.slice(0, offset).trim().length > 0 || mod === '~';
      if (inline) return v.join(' ');
      if (mod === '#') return v.map((x, i) => `${i + 1}. ${x}`).join('\n');
      return v.map((x) => `- ${x}`).join('\n');
    })).join('\n');
    return { text: out.replace(/\n{3,}/g, '\n\n').trim(), unknown: uniqBy(unknown, (x) => x), used };
  }

  function codeFields(sec) {
    return {
      CPT: sec.cpt.map((c) => `${c.code}${c.mods.length ? ' -' + c.mods.join(' -') : ''}  ${c.desc}`),
      ICD: sec.icd.map((c) => `${c.code}  ${c.desc}`),
    };
  }

  function applyTemplate(sec, tpl, head) {
    const F = Object.assign({}, head, sec.fields, codeFields(sec));
    const r = renderTemplate(tpl, F);
    const warnings = [];
    if (r.unknown.length) warnings.push(`Template has unknown field(s): ${r.unknown.join(', ')}.`);
    // Never lose a dictated finding: anything not placed by the template is appended.
    const placedIdx = new Set();
    (r.used || []).forEach((n) => ((sec.placed || {})[n] || []).forEach((i) => placedIdx.add(i)));
    const missing = (F.FINDINGS || []).filter((x, i) => !placedIdx.has(i) && !r.text.includes(x) && !(/^The terminal ileum (appeared normal|was examined)\.$/.test(x) && /\{\{\s*TERMINAL_ILEUM/.test(tpl)));
    let text = r.text;
    if (missing.length && !/\{\{\s*FINDINGS/.test(tpl)) {
      text += '\n\nADDITIONAL FINDINGS:\n' + missing.map((x) => `- ${x}`).join('\n');
      warnings.push('Some findings had no place in your template and were added under ADDITIONAL FINDINGS.');
    }
    return { text, warnings };
  }

  function generate(text, ctx) {
    ctx = ctx || {};
    const ac = ctx.autocorrect === false ? { text, changes: [] } : autocorrect(text, ctx.userFixes, ctx.ignoreFixes);
    text = ac.text;
    const res = generateInner(text, ctx);
    res.corrections = ac.changes; res.correctedText = text;
    return res;
  }

  function generateInner(text, ctx) {
    // EGD and colonoscopy use their "Default" template unless the caller passes its own (or explicitly none)
    const T = Object.assign({}, ctx.templates || {});
    ['egd', 'colonoscopy'].forEach((k) => { if (!(k in T)) T[k] = TEMPLATES[k].Default; else if (T[k] === null) delete T[k]; });
    ctx = Object.assign({}, ctx, { templates: T });
    const forced = ctx.procedure && ctx.procedure !== 'auto' ? ctx.procedure : null;
    const isErcp = forced === 'ercp' || (!forced && ERCP_TERMS.test(text || ''));
    if (isErcp) {
      const p = parseErcp(text);
      const indication = (INDICATIONS.ercp || []).find((x) => x.id === (ctx.indications || {}).ercp) || null;
      const sec = buildErcp(p, Object.assign({}, ctx, { indication, indicationOther: (ctx.indicationOther || {}).ercp }));
      const head = [];
      if (ctx.patient) head.push(`Patient: ${ctx.patient}`);
      if (ctx.mrn) head.push(`MRN: ${ctx.mrn}`);
      if (ctx.date) head.push(`Date of service: ${ctx.date}`);
      if (ctx.physician) head.push(`Endoscopist: ${ctx.physician}`);
      if (ctx.referring) head.push(`Referring: ${ctx.referring}`);
      if (ctx.sedation || p.global.sedation) head.push(`Sedation: ${ctx.sedation || p.global.sedation}`);
      const warnings = [];
      if (!p.global.cannulation && !p.global.failed) warnings.push('Cannulation was not dictated (e.g., "deep biliary cannulation achieved with sphincterotome and wire").');
      if (!p.global.fluoro) warnings.push('Fluoroscopy time was not dictated.');
      let report = (head.length ? head.join('\n') + '\n\n' : '') + sec.text;
      const tpl = (ctx.templates || {}).ercp;
      if (tpl) { const a = applyTemplate(sec, tpl, headFields(ctx, p.global)); report = a.text; warnings.push(...a.warnings); }
      return { report, sections: [sec], parsed: Object.assign({ procedure: 'ercp' }, p), warnings, unparsed: p.global.unparsed };
    }
    const parsed = parse(text, { procedure: forced });
    const kinds = parsed.procedure === 'both' ? ['egd', 'colonoscopy'] : [parsed.procedure];
    const sections = kinds.map((k) => {
      const indList = INDICATIONS[k];
      const indId = (ctx.indications || {})[k];
      const indication = indList.find((x) => x.id === indId) || null;
      return buildSection(k, parsed, Object.assign({}, ctx, { indication, indicationOther: (ctx.indicationOther || {})[k] }));
    });
    const header = [];
    if (ctx.patient) header.push(`Patient: ${ctx.patient}`);
    if (ctx.mrn) header.push(`MRN: ${ctx.mrn}`);
    if (ctx.date) header.push(`Date of service: ${ctx.date}`);
    if (ctx.physician) header.push(`Endoscopist: ${ctx.physician}`);
    if (ctx.referring) header.push(`Referring: ${ctx.referring}`);
    if (ctx.sedation) header.push(`Sedation: ${ctx.sedation}`);
    else if (parsed.global.sedation) header.push(`Sedation: ${parsed.global.sedation}`);
    if (ctx.instrument) header.push(`Instrument: ${ctx.instrument}`);
    const warnings = parsed.global.warnings.slice();
    const anyTpl = sections.some((s) => (ctx.templates || {})[s.kind]);
    let text_;
    if (anyTpl) {
      text_ = sections.map((s) => {
        const tpl = (ctx.templates || {})[s.kind];
        if (!tpl) return (header.length ? header.join('\n') + '\n\n' : '') + s.text;
        const a = applyTemplate(s, tpl, headFields(ctx, parsed.global)); warnings.push(...a.warnings); return a.text;
      }).join('\n\n' + '-'.repeat(60) + '\n\n');
    } else text_ = (header.length ? header.join('\n') + '\n\n' : '') + sections.map((s) => s.text).join('\n\n' + '-'.repeat(60) + '\n\n');
    if (kinds.length === 2) warnings.push('EGD and colonoscopy on the same day: report both; some payers want modifier 59/XS on the lower-valued family. Sedation by anesthesia is billed separately.');
    if (kinds.includes('colonoscopy') && !parsed.global.cecum && !parsed.global.incomplete) warnings.push('Cecal intubation was not dictated. Say "cecum reached, landmarks photographed" or "incomplete".');
    if (kinds.includes('colonoscopy') && prepAdequate(parsed.global) === null) warnings.push('Bowel prep quality was not dictated (e.g., "Boston 3 3 3").');
    if (kinds.includes('colonoscopy') && !parsed.global.withdrawal) warnings.push('Withdrawal time was not dictated.');
    return { report: text_, sections, parsed, warnings, unparsed: parsed.global.unparsed || [] };
  }

  // ---------- dictation training: Dee reads each term aloud with iPhone keyboard dictation,
  // and any mishearing becomes a personal word fix saved on the device.
  const TRAIN_TERMS = {
    Colonoscopy: ['cecum', 'appendiceal orifice', 'ileocecal valve', 'terminal ileum', 'ascending colon', 'hepatic flexure', 'transverse colon', 'splenic flexure', 'descending colon', 'sigmoid colon', 'rectosigmoid', 'rectum', 'retroflexion', 'diverticulosis', 'internal hemorrhoids', 'sessile polyp', 'pedunculated polyp', 'sessile serrated lesion', 'tubular adenoma', 'cold snare', 'hot snare', 'cold forceps', 'endoscopic mucosal resection', 'submucosal injection', 'tattoo', 'hemostatic clip', 'Boston bowel preparation scale', 'withdrawal time', 'angioectasia', 'argon plasma coagulation', 'ulcerative colitis', "Crohn's disease", 'microscopic colitis', 'Paris classification', 'lipoma'],
    EGD: ['esophagus', 'gastroesophageal junction', 'Z line', "Barrett's esophagus", 'esophagitis', 'Los Angeles grade', 'eosinophilic esophagitis', 'Schatzki ring', 'esophageal varices', 'band ligation', 'hiatal hernia', 'gastric cardia', 'fundus', 'antrum', 'pylorus', 'incisura', 'gastritis', 'erythema', 'erosions', 'gastric ulcer', 'duodenal bulb', 'duodenitis', 'H. pylori', 'celiac disease', 'scalloping', 'Savary dilator', 'balloon dilation', 'Candida', 'Prague classification', 'intestinal metaplasia', 'portal hypertensive gastropathy', 'epinephrine injection'],
    ERCP: ['ampulla', 'papilla', 'cholangiogram', 'pancreatogram', 'common bile duct', 'common hepatic duct', 'intrahepatic ducts', 'cystic duct', 'pancreatic duct', 'biliary sphincterotomy', 'sphincterotome', 'guidewire', 'deep biliary cannulation', 'choledocholithiasis', 'balloon sweep', 'extraction balloon', 'mechanical lithotripsy', 'cholangioscopy', 'SpyGlass', 'plastic stent', 'fully covered metal stent', 'French', 'filling defect', 'stricture', 'brushings', 'periampullary diverticulum', 'pneumobilia', 'precut sphincterotomy', 'fluoroscopy', 'rectal indomethacin'],
  };
  // Short everyday words are never turned into fixes: replacing them would damage normal sentences.
  const TRAIN_STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'to', 'is', 'it', 'was', 'with', 'for', 'at', 'by', 'no', 'not', 'this', 'that', 'yes', 'okay', 'ok', 'next', 'normal', 'is it', 'i', 'me', 'my']);
  function trainNorm(t) { return String(t || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  // Compare what dictation typed with the term. Returns { ok } when it already comes out right
  // (directly or after existing fixes), { fix } when a new fix should be saved, or a reason it can't.
  function trainCheck(target, heard, userFixes) {
    const h = String(heard || '').trim().replace(/[.,;:!?]+$/, '').trim();
    if (!h) return { ok: false, empty: true };
    const want = trainNorm(target);
    if (trainNorm(h) === want) return { ok: true };
    const fixed = autocorrect(h, userFixes).text;
    if (trainNorm(fixed) === want || trainNorm(fixed) === trainNorm(autocorrect(target, userFixes).text)) return { ok: true, viaFix: fixed };
    if (TRAIN_STOP.has(trainNorm(h)) || trainNorm(h).length < 3) return { ok: false, unsafe: true, heard: h };
    return { ok: false, fix: { heard: h, meant: target } };
  }

  function headFields(ctx, g) {
    return { PATIENT: ctx.patient || '', MRN: ctx.mrn || '', DATE: ctx.date || '', ENDOSCOPIST: ctx.physician || '', REFERRING: ctx.referring || '', SEDATION: ctx.sedation || (g && g.sedation) || '', INSTRUMENT: ctx.instrument || '' };
  }

  const API = { autocorrect, CORRECTIONS, TEMPLATES, FIELD_HELP, renderTemplate, generate, parse, segment, INDICATIONS, normalizeNumbers, detectInterventions, TRAIN_TERMS, trainCheck, trainNorm, version: '0.6.1' };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.EndoWriter = API;
})(typeof window !== 'undefined' ? window : this);
