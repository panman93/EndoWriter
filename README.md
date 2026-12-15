# EndoWriter (prototype v0.5)

Turns dictated EGD and colonoscopy findings into a structured report with
suggested CPT/HCPCS and ICD-10-CM codes. Supports EGD, colonoscopy and ERCP. Everything runs inside the web page on
your computer; nothing is uploaded.

## On iPhone
Open https://panman93.github.io/EndoWriter/ in Safari, then Share › Add to Home Screen.
It opens full screen like an app and works offline after the first visit.
Tap the dictation box and use the microphone on the keyboard. Settings › General › Keyboard shows whether dictation is processed on the iPhone.
`dist/endowriter-app.html` is the same app as one file (engine built in); rebuild it with `npm run build`.

## Use it on a computer
1. Keep `index.html` and `engine.js` in the same folder and open `index.html`
   in Chrome or Edge.
2. Pick the payer (Medicare / Commercial) and the indication.
3. Click the microphone (or Alt+M) and dictate, one finding per phrase. Say
   "next" between findings. You can also type, or use Dragon / Windows Win+H /
   macOS dictation straight into the box.
4. Edit the report if needed ("Lock my edits" stops it being regenerated),
   then Copy or Print / PDF.

Lines the program does not understand are shown in red and left out of the
report, so nothing silently disappears.

## Speech and privacy
Recent Chrome versions can recognize speech on the device; the page turns
that on when available and tells you which mode you are in. If it says audio
may go to the browser maker's servers, avoid saying patient identifiers, or
use Dragon / OS dictation instead.

## Codes
All codes are suggestions for physician and coder review. Rules built in:
- One code per technique (biopsy 45380/43239 once, however many biopsies).
- Biopsy + snare of the same lesion: snare only. Different lesions: 59/XS on
  the secondary code.
- Prophylactic clips are not coded as bleeding control.
- Screening colonoscopy: Medicare G0121/G0105 when normal, PT modifier when
  converted; commercial modifier 33. Follow-on after positive stool test: KX
  (Medicare). Z12.11 sequenced first.
- Incomplete colonoscopy: Medicare -53; commercial -52 (or -53 if stopped
  for patient risk).
- Polyps code as K63.5 / K62.1 until pathology, with the D12.x site code shown
  for after pathology.

Code tables were checked against 2026 references (CMS billing articles,
2026 GI reimbursement sheets). Re-check each January when CPT/ICD-10 update.

## Send from iPhone to a computer
1. On the computer open https://panman93.github.io/EndoWriter/#receive (bookmark it).
   It shows a 12-character pairing code.
2. On the iPhone: Report › Send to computer › type the code › Send. The phone
   remembers the pairing for 12 hours, so later cases are one tap.
3. On the computer, use Copy full report or the per-section Copy buttons and
   paste into the op report (gMed, Provation, any EHR).

How it is protected: the code never leaves the two devices. Both derive an
AES-256-GCM key and a random channel name from it (PBKDF2, 150k rounds). The
report is encrypted on the phone and passed through a public relay (ntfy.sh)
with caching turned off, so the relay only forwards unreadable data and keeps
nothing. Received reports live only in the open browser tab. If a hospital
network blocks ntfy.sh, the computer page says so.

## Misheard medical words
Dictation often mishears GI terms ("Colin geogram", "papaya", "billy citron",
"10 friends", "terminal ilium"). `engine.js` corrects common ones before
building the report (`CORRECTIONS`) and lists every change on screen. Tap ✕ to
stop a word being changed, "Fix the words in my dictation too" to rewrite the
dictation box, and add your own fixes under "My word fixes" (saved on the
device).

**Train dictation** (blue button on the Dictate tab, or open `#train`): the app
shows ~100 EGD, colonoscopy and ERCP terms one at a time (`TRAIN_TERMS`). Say
each with keyboard dictation and tap Check. If what was typed differs from the
term, it is saved as a personal word fix. Redo removes the fix, Skip moves on,
progress is remembered, and you can add your own terms. Everyday words like
"the" are never saved as fixes.

## Templates
Templates tab (phone) or "My templates" card (desktop): one template per
procedure, saved in that browser on that device. Fields in {{ }} are filled
from the dictation; {{FIELD|text}} prints your own wording when nothing was
dictated; {{IMPRESSION#}} numbers a list; [[ ... ]] is dropped when a field in
it is empty. Findings with no place in the template go under ADDITIONAL
FINDINGS. Presets: Standard and Organ by organ (EGD, colonoscopy), Standard
and By structure (ERCP).

## ERCP coding rules
- 43274 per stent (59 on each additional), 43276 per stent exchanged, 43277 per duct.
- Sphincterotomy (43262) is included in 43274/43276/43277 for the same duct.
- Dilation is included in a stent placed in the same duct.
- 43264 only when stones/debris are found; not with 43265 (lithotripsy).
- 43275 once per session; +43273 cholangioscopy add-on once.
- Failed cannulation with no ductal contrast: report 43235.
- 74328/74329/74330 (-26) only if you document your own interpretation; 76000 never.

## Next steps (planned)
- Optional Claude parsing for free-form dictation, once a HIPAA BAA is in place.
- Pathology follow-up: enter histology, get final ICD codes and USMSTF interval.
- Custom templates / phrases per physician; EHR export.

## Development
- `engine.js`: parsing, report text, templates and code suggestions (no dependencies; works in the browser and Node).
- `index.html`: the page (dictation, report, copy by section, codes, templates).
- `npm test`: regression checks for suggested codes (`tests/check.js`). `tests/sample-*.js` print full sample reports.
- `npm run build`: writes `dist/endowriter-app.html` (single file used for the iPhone link).

No patient data is stored in this repository. Sample dictations in the tests are synthetic.
