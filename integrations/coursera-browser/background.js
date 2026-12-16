// Browser-level activity only. No content scripts, history permission or DOM access.
let port = null, pending = null, previous = null, generation = 0, busy = false;
let enabled = false, timer = null;
const HOST = 'app.me.coursera_companion';
function reset() { previous = null; generation++; }
function disconnect() {
  const old = port;
  port = null;
  if (pending) { const p = pending; pending = null; clearTimeout(p.timer); p.reject(new Error('Disconnected')); }
  if (old) old.disconnect();
  reset();
}
function request(message) {
  if (!port) {
    const opened = chrome.runtime.connectNative(HOST);
    port = opened;
    opened.onMessage.addListener(reply => {
      if (port !== opened || !pending) return;
      const p = pending; pending = null; clearTimeout(p.timer); p.resolve(reply);
    });
    opened.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port === opened) disconnect();
    });
  }
  return new Promise((resolve,reject) => {
    const handle = setTimeout(() => disconnect(),5000);
    pending = {resolve,reject,timer:handle};
    try { port.postMessage(message); }
    catch { disconnect(); }
  });
}
function courseKey(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || !['www.coursera.org','coursera.org'].includes(u.hostname) ||
        u.username || u.password || u.port) return null;
    // Only actual learner course routes, not marketing, signup, or payment pages.
    const match = /^\/learn\/([a-z0-9_-]+)\/(?:lecture|supplement|quiz|assignment|exam|programming|peer|discussion|home)(?:\/|$)/i.exec(u.pathname);
    return match ? 'coursera:/learn/'+match[1].toLowerCase() : null;
  } catch { return null; }
}
async function snapshot(keys) {
  const currentGeneration = generation;
  const w = await chrome.windows.getLastFocused({windowTypes:['normal']});
  if (!w.focused || w.id === undefined) return null;
  const idleState = await chrome.idle.queryState(300);
  if (idleState !== 'active' && idleState !== 'idle') return null;
  const [tab] = await chrome.tabs.query({active:true,windowId:w.id});
  if (!tab || tab.id === undefined || currentGeneration !== generation) return null;
  const key = courseKey(tab.url);
  if (!key || !keys.includes(key)) return null;
  // Passive lectures can be studied without touching the keyboard. Browser
  // audibility is only a coarse signal; do not read media, DOM or audio content.
  const passive = idleState === 'idle';
  if (passive && !(tab.audible === true && /^\/learn\/[^/]+\/lecture\//i.test(new URL(tab.url).pathname))) return null;
  return {key,tabId:tab.id,windowId:w.id,wall:Date.now(),mono:performance.now(),generation,passive};
}
async function tick() {
  if (!enabled || busy) return;
  busy = true;
  try {
    const reply = await request({kind:'list'});
    if (!enabled || !reply?.ok || !Array.isArray(reply.keys)) {reset();return;}
    const current = await snapshot(reply.keys);
    const old = previous;
    previous = current;
    if (!enabled || !current || !old || old.key !== current.key || old.tabId !== current.tabId ||
        old.windowId !== current.windowId || old.generation !== current.generation) return;
    const elapsed = current.mono-old.mono, wall = current.wall-old.wall;
    if (elapsed <= 0 || wall <= 0 || elapsed > 45000 || wall > 45000 || Math.abs(wall-elapsed)>1000) return;
    const end = Math.floor(current.wall/1000);
    const start = Math.ceil((current.wall-Math.min(elapsed,wall))/1000);
    if (end <= start) return;
    await request({kind:'record',activity:{eventId:crypto.randomUUID(),courseKey:current.key,startSec:start,endSec:end}});
  } catch { reset(); }
  finally { busy = false; }
}
async function configure() {
  const settings = await chrome.storage.local.get('enabled');
  enabled = settings.enabled === true;
  reset();
  if (timer !== null) {clearInterval(timer);timer=null;}
  if (!enabled) {disconnect();await chrome.alarms.clear('sample');return;}
  await chrome.alarms.create('sample',{periodInMinutes:0.5});
  timer = setInterval(()=>void tick(),15000);
  void tick();
}
chrome.runtime.onStartup.addListener(()=>void configure());
chrome.runtime.onInstalled.addListener(()=>void configure());
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local' && changes.enabled) void configure();});
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='sample') void tick();});
chrome.tabs.onActivated.addListener(reset);
chrome.tabs.onRemoved.addListener(id=>{if(previous?.tabId===id) reset();});
chrome.tabs.onUpdated.addListener((id,change)=>{if(previous?.tabId===id && (change.url!==undefined || change.status==='loading' || (previous.passive && change.audible===false)))reset();});
chrome.windows.onFocusChanged.addListener(reset);
chrome.idle.setDetectionInterval(300);
chrome.idle.onStateChanged.addListener(reset);
void configure();
