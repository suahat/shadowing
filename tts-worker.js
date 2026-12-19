// AI 목소리(Kokoro-82M) 작업자: 폰 안에서 문장을 소리로 바꿔요. 글자는 어디에도 보내지 않아요.
// 모델과 프로그램은 처음 한 번만 Hugging Face·jsDelivr에서 받아 브라우저에 저장돼요.
import { KokoroTTS, env } from 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let ttsP = null;

function load(){
  if (ttsP) return ttsP;
  const files = {};
  ttsP = KokoroTTS.from_pretrained(MODEL, {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => {
      if (p.status === 'progress' && p.file){
        files[p.file] = [p.loaded || 0, p.total || 0];
        let a = 0, b = 0;
        for (const k in files){ a += files[k][0]; b += files[k][1]; }
        postMessage({ type: 'progress', loaded: a, total: b });
      }
    }
  }).then(t => { postMessage({ type: 'ready' }); return t; })
    .catch(e => { ttsP = null; throw e; });
  return ttsP;
}

// 긴 문장은 나눠서 만든 뒤 이어 붙여요 (모델 한 번에 약 500토큰 한도).
function chunks(text){
  const parts = text.match(/[^.!?…]+[.!?…]*["'”’)]*\s*/g) || [text];
  const out = []; let cur = '';
  for (const p of parts){
    if ((cur + p).length > 220 && cur){ out.push(cur.trim()); cur = ''; }
    cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function wav(samples, sr){
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++){ const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return buf;
}

let queue = Promise.resolve();
onmessage = e => {
  const m = e.data;
  if (m.type === 'load'){ load().catch(err => postMessage({ type: 'error', message: String(err && err.message || err) })); return; }
  if (m.type !== 'gen') return;
  queue = queue.then(async () => {
    try{
      const tts = await load();
      const pieces = [];
      let sr = 24000;
      for (const c of chunks(m.text)){
        const a = await tts.generate(c, { voice: m.voice, speed: m.speed || 1 });
        sr = a.sampling_rate; pieces.push(a.audio);
      }
      const gap = Math.round(sr * 0.12), len = pieces.reduce((n, p) => n + p.length + gap, gap);
      const all = new Float32Array(len); let o = gap;
      for (const p of pieces){ all.set(p, o); o += p.length + gap; }
      const buf = wav(all, sr);
      postMessage({ type: 'done', id: m.id, buf }, [buf]);
    }catch(err){
      postMessage({ type: 'fail', id: m.id, message: String(err && err.message || err) });
    }
  });
};
