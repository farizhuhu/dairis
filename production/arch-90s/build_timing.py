#!/usr/bin/env python3 -I
"""Timing, SRT and narration for the V05 architecture film. Run: python3 -I build_timing.py"""
import json, subprocess, os, re
ROOT = "/tmp/claude-0/s/415688884659/scratchpad/arch-video"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = f"{ROOT}/out"; WORK = f"{ROOT}/work"
TEMPO, LEAD, TAIL, TOTAL = 1.05, 0.25, 0.17, 90.0

def dur(p):
    return float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",p]).decode())

orig = [dur(f"{ROOT}/audio/a{i}.mp3") for i in range(1, 9)]
d = [x / TEMPO for x in orig]
start, t = [], 0.0
for i in range(8):
    start.append(round(t, 4)); t += LEAD + d[i] + (TAIL if i < 7 else 0)
clip_end = start[7] + LEAD + d[7]
assert TOTAL - clip_end >= 2.0, TOTAL - clip_end

# captions: (a, b, text) relative to clip start; pinned to detected pauses (tempo-adjusted)
CAPS = {
 1: [(0.05,4.30,"Customers reach us by voice, WhatsApp, live chat and email"),
     (4.82,8.30,"Every message lands in Daisy, our omnichannel platform")],
 2: [(0.05,4.30,"Before any AI sees it, the Data Warden checks it against policy"),
     (4.40,8.30,"And masks names, identity numbers and account details")],
 3: [(0.05,5.55,"Some content, such as attachments and scans, is marked local only"),
     (5.87,8.55,"It never leaves our own GPU farm")],
 4: [(0.05,2.95,"Airis chooses the least AI necessary"),
     (3.60,9.67,"Repeatable work runs on rules, scripts, APIs and RPA, with no model tokens"),
     (10.24,13.57,"Language tasks go to local models on our GPU farm"),
     (14.04,19.80,"Only masked data, where policy permits, may reach an approved external model")],
 5: [(0.05,6.00,"Every answer passes a quality gate, benchmarked on expert-approved gold cases"),
     (6.49,12.50,"Pass, and it is released. Fail, and it goes to an approved fallback or a person")],
 6: [(0.05,4.25,"Approved results also teach compact local models through distillation"),
     (4.77,11.10,"Over time, more work runs in house, at lower cost, and less data ever leaves")],
 7: [(0.05,6.55,"Every decision is logged: rule or model version, time, actor and outcome"),
     (7.08,10.50,"And failover never bypasses data governance")],
 8: [(0.50,None,"The least AI necessary. Data protected by design. Results you can audit.")],
}
caps = []
for i in range(1, 9):
    base = start[i-1] + LEAD
    for a, b, txt in CAPS[i]:
        assert len(txt) <= 80, (len(txt), txt)
        caps.append({"a": round(base+a,3), "b": round(base+b,3) if b else TOTAL, "text": txt})

# hold each caption until the next one starts when the gap is under 1.2 s (no empty band)
for i in range(len(caps)-1):
    gap = caps[i+1]["a"] - caps[i]["b"]
    if 0 < gap < 1.2:
        caps[i]["b"] = caps[i+1]["a"]

script = {"tempo":TEMPO,"lead":LEAD,"tail":TAIL,"total":TOTAL,"start":start,"dur":[round(x,4) for x in d],
          "clipStart":[round(s+LEAD,4) for s in start],"clipEnd":round(clip_end,4),"captions":caps}
json.dump(script, open(f"{HERE}/script.json","w"), indent=1)
open(f"{HERE}/script.js","w").write("window.SCRIPT = " + json.dumps(script) + ";\n")

def ts(x):
    ms = round(x*1000); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"
with open(f"{OUT}/V05_architecture_90s.srt","w") as f:
    for k, c in enumerate(caps, 1):
        f.write(f"{k}\n{ts(c['a'])} --> {ts(c['b'])}\n{c['text']}\n\n")

# narration (only rebuilt when REBUILD_AUDIO=1; the eight clips and timing are fixed)
if not os.environ.get('REBUILD_AUDIO'):
    print('captions + srt written; narration untouched'); raise SystemExit(0)
os.makedirs(WORK, exist_ok=True)
for i in range(1, 9):
    subprocess.check_call(["ffmpeg","-v","error","-y","-i",f"{ROOT}/audio/a{i}.mp3","-af",f"atempo={TEMPO}","-ar","48000","-ac","1",f"{WORK}/t{i}.wav"])
ins = sum([["-i", f"{WORK}/t{i}.wav"] for i in range(1, 9)], [])
fc = ";".join(f"[{i}:a]adelay={round((start[i]+LEAD)*1000)}:all=1[d{i}]" for i in range(8))
fc += ";" + "".join(f"[d{i}]" for i in range(8)) + f"amix=inputs=8:normalize=0:duration=longest,apad=whole_dur={TOTAL},atrim=0:{TOTAL},aformat=sample_fmts=fltp:channel_layouts=mono[raw]"
subprocess.check_call(["ffmpeg","-v","error","-y",*ins,"-filter_complex",fc,"-map","[raw]","-c:a","pcm_f32le",f"{WORK}/raw.wav"])
r = subprocess.run(["ffmpeg","-i",f"{WORK}/raw.wav","-af","loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json","-f","null","-"],capture_output=True,text=True)
m = json.loads(re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr, re.S).group(0))
ln = (f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
      f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
subprocess.check_call(["ffmpeg","-v","error","-y","-i",f"{WORK}/raw.wav","-af",
    f"{ln},alimiter=limit=0.89:level=disabled,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur={TOTAL},atrim=0:{TOTAL}",
    "-c:a","pcm_s16le",f"{OUT}/narration.wav"])
print(json.dumps({"start":start,"clipEnd":clip_end,"hold":TOTAL-clip_end}, indent=1))
