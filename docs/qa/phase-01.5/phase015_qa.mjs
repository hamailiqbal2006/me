import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const QA_DIR = 'd:\\ME\\docs\\qa\\phase-01.5';
const FRAMES_DIR =
  'C:\\Users\\Annihilation\\.gemini\\antigravity\\brain\\5087f505-bf16-406b-933a-e86e8d32a4a1\\scratch\\p015_frames';
const WV2_PROFILE =
  'C:\\Users\\Annihilation\\.gemini\\antigravity\\brain\\5087f505-bf16-406b-933a-e86e8d32a4a1\\scratch\\wv2_profile_015';
const EXE_PATH = 'd:\\ME\\apps\\desktop\\src-tauri\\target\\debug\\me-desktop.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.frames = [];
    this.capturing = false;
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        if (msg.method === 'Page.screencastFrame') {
          if (this.capturing) {
            this.frames.push({
              data: msg.params.data,
              ts: msg.params.metadata?.timestamp || Date.now() / 1000,
            });
          }
          this.send('Page.screencastFrameAck', { sessionId: msg.params.sessionId }).catch(() => {});
        } else {
          this.events.push(msg);
        }
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }
  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(QA_DIR, filename);
    await fs.writeFile(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }
  async startRecording() {
    this.frames = [];
    this.capturing = true;
    await this.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  }
  async stopRecordingAndEncode(baseName) {
    this.capturing = false;
    await this.send('Page.stopScreencast').catch(() => {});
    const frames = this.frames.slice();
    const dir = path.join(FRAMES_DIR, baseName);
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
    for (let i = 0; i < frames.length; i++) {
      await fs.writeFile(
        path.join(dir, `frame_${String(i).padStart(4, '0')}.png`),
        Buffer.from(frames[i].data, 'base64')
      );
    }
    let mp4Path = null;
    let gifPath = null;
    if (frames.length >= 2) {
      const durationSec = Math.max(0.4, frames[frames.length - 1].ts - frames[0].ts);
      const fps = Math.max(8, Math.min(24, Math.round(frames.length / durationSec)));
      mp4Path = path.join(QA_DIR, `${baseName}.mp4`);
      gifPath = path.join(QA_DIR, `${baseName}.gif`);
      await runFfmpeg([
        '-y',
        '-framerate',
        String(fps),
        '-i',
        path.join(dir, 'frame_%04d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        mp4Path,
      ]);
      await runFfmpeg([
        '-y',
        '-framerate',
        String(Math.min(18, fps)),
        '-i',
        path.join(dir, 'frame_%04d.png'),
        '-vf',
        'scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer',
        gifPath,
      ]);
    }
    return { frameCount: frames.length, mp4Path, gifPath };
  }
  close() {
    this.ws.close();
  }
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: 'ignore' });
    p.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
    p.on('error', reject);
  });
}

async function waitForCdpTarget() {
  for (let i = 0; i < 45; i++) {
    try {
      const resp = await fetch('http://127.0.0.1:9226/json/list');
      if (resp.ok) {
        const list = await resp.json();
        const page = list.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:1420'));
        if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await sleep(300);
  }
  throw new Error('Timed out waiting for WebView2 CDP on 9226');
}

async function main() {
  await fs.mkdir(QA_DIR, { recursive: true });
  await fs.mkdir(FRAMES_DIR, { recursive: true });

  const child = spawn(EXE_PATH, [], {
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: WV2_PROFILE,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9226',
    },
    stdio: 'ignore',
  });

  let cdp;
  const report = {
    consoleErrors: [],
    exceptions: [],
    floatingCapsule: {},
    inboxDrawer: {},
    responsiveMatrix: {},
    scalingMatrix: {},
    regressions: {},
    recordings: {},
    screenshots: [],
  };

  try {
    const wsUrl = await waitForCdpTarget();
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await sleep(1250);

    // 1. Standard desktop 1366x768 -> Floating notification continuous recording + overlap/centering telemetry
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(250);

    await cdp.startRecording();
    await sleep(140);
    await cdp.evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Contract audit and verification'))?.click()`);
    await sleep(380);

    report.floatingCapsule.placement = await cdp.evalJs(`(() => {
      const region = document.querySelector('[data-floating-region="top-centre"]');
      const card = region?.firstElementChild;
      const ws = document.querySelector('main.me-today-canvas');
      const h1 = document.querySelector('h1');
      const bell = document.querySelector('button[aria-label="Notifications"]');
      const closeBtn = document.querySelector('button[aria-label="Close window"]');
      const playLearn = document.querySelector('button[aria-label="Play learning session"], button[aria-label="Pause learning session"]');
      if (!card || !ws) return { visible: false };
      const cr = card.getBoundingClientRect();
      const wr = ws.getBoundingClientRect();
      const hits = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return !(cr.right <= r.left || cr.left >= r.right || cr.bottom <= r.top || cr.top >= r.bottom);
      };
      const capCenter = cr.left + cr.width / 2;
      const wsCenter = wr.left + wr.width / 2;
      return {
        visible: true,
        text: card.innerText.replace(/\\n/g, ' | '),
        top: Math.round(cr.top),
        width: Math.round(cr.width),
        height: Math.round(cr.height),
        centerDeltaPx: Math.round(Math.abs(capCenter - wsCenter)),
        belowWindowControls: cr.top >= 44,
        overlapsTodayHeading: hits(h1),
        overlapsBell: hits(bell),
        overlapsCloseBtn: hits(closeBtn),
        overlapsPlayLearning: hits(playLearn),
        onlyOneRenderedAtATime: region.children.length === 1,
      };
    })()`);
    report.screenshots.push(await cdp.screenshot('p015_01_floating_top_centre.png'));

    // Queue second notification and test 1-at-a-time queue advance & dismiss
    await cdp.evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Evening reading: Chapter 7'))?.click()`);
    await sleep(250);
    const singleWhileQueued = await cdp.evalJs(`document.querySelector('[data-floating-region="top-centre"]')?.children.length === 1`);
    await cdp.evalJs(`document.querySelector('button[aria-label="Dismiss notification"]')?.click()`);
    await sleep(420);
    const secondEnteredText = await cdp.evalJs(`document.querySelector('[data-floating-region="top-centre"]')?.innerText.replace(/\\n/g, ' | ') || null`);
    await sleep(300);
    await cdp.evalJs(`document.querySelector('button[aria-label="Dismiss notification"]')?.click()`);
    await sleep(360);
    report.floatingCapsule.queueBehavior = {
      singleWhileQueued,
      secondEnteredText,
      dismissedCleanly: await cdp.evalJs(`!document.querySelector('[data-floating-region="top-centre"]')?.firstElementChild`),
    };
    report.recordings.floating = await cdp.stopRecordingAndEncode('p015_rec_floating');

    // Focus suppression test
    await cdp.evalJs(`document.querySelector('button[aria-label="Start focus timer"]')?.click()`);
    await sleep(280);
    await cdp.evalJs(`document.querySelector('button[aria-label="Dismiss notification"]')?.click()`);
    await sleep(220);
    await cdp.evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('LLM Fundamentals — Session 04'))?.click()`);
    await sleep(280);
    report.floatingCapsule.suppressedDuringFocus = await cdp.evalJs(`!document.querySelector('[data-floating-region="top-centre"]')?.firstElementChild`);
    await cdp.evalJs(`document.querySelector('button[aria-label="Reset focus timer"]')?.click()`);
    await sleep(200);

    // 2. Full INBOX. Drawer Continuous Recording + Filters + Persistent Reminders + Clear Read + Empty State
    await cdp.startRecording();
    await sleep(140);
    await cdp.evalJs(`document.querySelector('button[aria-label="Notifications"]')?.click()`);
    await sleep(520);
    report.inboxDrawer.carbonMetrics = await cdp.evalJs(`(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="INBOX."]');
      const bell = document.querySelector('button[aria-label="Notifications"]');
      if (!dlg) return { open: false };
      const dr = dlg.getBoundingClientRect();
      const txt = dlg.textContent || '';
      return {
        open: true,
        hasHeadingINBOX: dlg.innerText.includes('INBOX.'),
        hasTodayAndEarlierGroups: txt.includes('Today.') && txt.includes('Earlier.'),
        bellAriaExpanded: bell?.getAttribute('aria-expanded') === 'true',
        width: Math.round(dr.width),
        height: Math.round(dr.height),
        top: Math.round(dr.top),
        belowWindowControls: dr.top >= 46,
        anchoredRight: Math.abs(window.innerWidth - dr.right - 12) <= 2,
      };
    })()`);
    report.screenshots.push(await cdp.screenshot('p015_02_inbox_carbon.png'));

    // Switch filter All -> Unread -> mark first unread read -> Escape -> verify return focus & persistence
    await cdp.evalJs(`Array.from(document.querySelectorAll('[role="tab"]')).find(el => el.textContent.includes('Unread'))?.click()`);
    await sleep(260);
    const unreadTabSelected = await cdp.evalJs(`Array.from(document.querySelectorAll('[role="tab"]')).find(el => el.textContent.includes('Unread'))?.getAttribute('aria-selected') === 'true'`);
    await cdp.evalJs(`Array.from(document.querySelectorAll('[role="dialog"][aria-label="INBOX."] button')).find(b => b.innerText.includes('+35 XP') || b.innerText.includes('Time to learn.'))?.click()`);
    await sleep(240);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(360);
    const closedOnEscape = await cdp.evalJs(`!document.querySelector('[role="dialog"][aria-label="INBOX."]')`);
    const focusReturnedToBell = await cdp.evalJs(`document.activeElement?.getAttribute('aria-label') === 'Notifications'`);
    report.recordings.inbox = await cdp.stopRecordingAndEncode('p015_rec_inbox');

    await cdp.evalJs(`document.querySelector('button[aria-label="Notifications"]')?.click()`);
    await sleep(360);
    const persistedUnreadTab = await cdp.evalJs(`Array.from(document.querySelectorAll('[role="tab"]')).find(el => el.textContent.includes('Unread'))?.getAttribute('aria-selected') === 'true'`);
    await cdp.evalJs(`Array.from(document.querySelectorAll('[role="tab"]')).find(el => el.textContent.includes('All'))?.click()`);
    await sleep(240);

    await cdp.evalJs(`document.querySelector('button[aria-label="Mark all as read"]')?.click()`);
    await sleep(200);
    await cdp.evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Clear read notifications')?.click()`);
    await sleep(220);
    const afterClearRead = await cdp.evalJs(`(() => {
      const txt = document.querySelector('[role="dialog"][aria-label="INBOX."]')?.innerText || '';
      return {
        keepsPersistentReminder: txt.includes('Time to learn.') && txt.includes('Schedule adjusted.'),
        removedNonPersistentRead: !txt.includes('Morning commitments completed'),
      };
    })()`);

    await cdp.evalJs(`Array.from(document.querySelectorAll('[role="tab"]')).find(el => el.textContent.includes('Unread'))?.click()`);
    await sleep(220);
    const emptyCaughtUpState = await cdp.evalJs(`document.querySelector('[role="dialog"][aria-label="INBOX."]')?.innerText.includes('All caught up.')`);
    await cdp.evalJs(`Array.from(document.querySelectorAll('[role="tab"]')).find(el => el.textContent.includes('All'))?.click()`);
    await sleep(220);
    report.inboxDrawer.functional = {
      unreadTabSelected,
      closedOnEscape,
      focusReturnedToBell,
      persistedUnreadTab,
      afterClearRead,
      emptyCaughtUpState,
    };

    // 3. Warm Ivory INBOX. Screenshot
    await cdp.evalJs(`document.querySelector('button[aria-label="Close Inbox"]')?.click()`);
    await sleep(300);
    await cdp.evalJs(`document.querySelector('button[aria-label="Toggle colour theme"]')?.click()`);
    await sleep(320);
    await cdp.evalJs(`document.querySelector('button[aria-label="Notifications"]')?.click()`);
    await sleep(420);
    report.screenshots.push(await cdp.screenshot('p015_03_inbox_ivory.png'));

    // 4. Actual Half-Screen Snapped INBOX. via live window Snap Left Half
    await cdp.evalJs(`document.querySelector('button[aria-label="Toggle colour theme"]')?.click()`);
    await sleep(280);
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await sleep(200);
    await cdp.evalJs(`document.querySelector('button[aria-label="Maximize window"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
    await sleep(240);
    await cdp.evalJs(`Array.from(document.querySelectorAll('[role="menuitem"]')).find(b => b.textContent.includes('Left half'))?.click()`);
    await sleep(480);
    report.inboxDrawer.halfScreen = await cdp.evalJs(`(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="INBOX."]');
      if (!dlg) return null;
      const r = dlg.getBoundingClientRect();
      return {
        winW: window.innerWidth,
        drawerW: Math.round(r.width),
        leftMargin: Math.round(r.left),
        fitsViewport: r.left >= 12 && r.right <= window.innerWidth,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    })()`);
    report.screenshots.push(await cdp.screenshot('p015_04_inbox_half_screen.png'));
    await cdp.evalJs(`document.querySelector('button[aria-label="Close Inbox"]')?.click()`);
    await sleep(260);
    await cdp.evalJs(`document.querySelector('button[aria-label="Restore window"]')?.click()`);
    await sleep(380);

    // 5. Multi-Viewport & Scaling Matrix verifying Centered Floating Capsule + Zero Overflow
    const viewports = [
      ['1920x1080', 1920, 1080],
      ['1366x768', 1366, 768],
      ['1280x800', 1280, 800],
      ['960x640', 960, 640],
      ['683x768_half1366', 683, 768],
      ['640x800_half1280', 640, 800],
      ['480x520_min', 480, 520],
    ];
    for (const [label, w, h] of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(200);
      await cdp.evalJs(`document.querySelector('button[aria-label="Hall of Fame"]')?.click()`);
      await sleep(240);
      report.responsiveMatrix[label] = await cdp.evalJs(`(() => {
        const reg = document.querySelector('[data-floating-region="top-centre"]');
        const ws = document.querySelector('main.me-today-canvas');
        const h1 = document.querySelector('h1');
        const cr = reg?.firstElementChild?.getBoundingClientRect();
        const wr = ws?.getBoundingClientRect();
        const hr = h1?.getBoundingClientRect();
        const capCenter = cr ? cr.left + cr.width / 2 : 0;
        const wsCenter = wr ? wr.left + wr.width / 2 : 0;
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          capsuleVisible: Boolean(cr),
          centerDeltaPx: cr ? Math.round(Math.abs(capCenter - wsCenter)) : null,
          overlapsTodayHeading: Boolean(cr && hr && !(cr.right <= hr.left || cr.left >= hr.right || cr.bottom <= hr.top || cr.top >= hr.bottom)),
        };
      })()`);
    }
    for (const s of [1, 1.25, 1.5]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: s, mobile: false });
      await sleep(160);
      report.scalingMatrix[`scale_${Math.round(s * 100)}pct`] = await cdp.evalJs(`({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      })`);
    }

    // 6. Core Regressions Check
    await cdp.evalJs(`document.querySelector('button[aria-label="Toggle reduced motion"]')?.click()`);
    await sleep(160);
    report.regressions = await cdp.evalJs(`({
      xpTotal1525Preserved: document.body.innerText.includes('1,525 XP'),
      allDonePreserved: document.body.innerText.includes('All done.'),
      todayRemainsActive: document.querySelector('button[aria-label="Today"]')?.getAttribute('aria-current') === 'page',
      hallOfFameNotActive: document.querySelector('button[aria-label="Hall of Fame"]')?.getAttribute('aria-current') !== 'page',
      reducedMotionActive: document.querySelector('button[aria-label="Toggle reduced motion"]')?.getAttribute('aria-pressed') === 'true',
    })`);

    for (const ev of cdp.events) {
      if (ev.method === 'Runtime.exceptionThrown') {
        report.exceptions.push(ev.params.exceptionDetails?.text || 'Exception');
      }
      if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
        report.consoleErrors.push(ev.params.args.map((a) => a.value || a.description).join(' '));
      }
    }

    const exitPromise = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    await cdp.evalJs(`document.querySelector('button[aria-label="Close window"]')?.click()`).catch(() => {});
    await Promise.race([exitPromise, sleep(2000)]);

    const outJson = JSON.stringify(report, null, 2);
    await fs.writeFile(path.join(QA_DIR, 'qa_report_015.json'), outJson, 'utf8');
    console.log(outJson);
  } finally {
    cdp?.close();
    try { child.kill(); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
