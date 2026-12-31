"""Build and validate Ogg Opus sidecars for existing local MP3 audio.
Requires Python 3, numpy, FFmpeg with libopus (FFMPEG_EXE or imageio_ffmpeg).
Originals are read only. Existing sidecars are not overwritten unless --replace.
Use --sample for representative quality comparison, --workers 2 for full build.
Reports record SHA-256, duration, waveform statistics and precise exclusions.
"""
import argparse, concurrent.futures, hashlib, json, math, os, pathlib, re, subprocess, tempfile
import numpy as np
ROOT = pathlib.Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
MANIFEST = ROOT / "src/audio/audio-assets.generated.ts"
RATE = 48000
FF = os.environ.get("FFMPEG_EXE")
if not FF:
    import imageio_ffmpeg
    FF = imageio_ffmpeg.get_ffmpeg_exe()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def ff(*args, raw=None):
    result = subprocess.run([FF,"-hide_banner","-nostdin","-threads","1",*map(str,args)],
        input=raw,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=45)
    if result.returncode:
        raise RuntimeError(result.stderr.decode("utf-8","replace")[-2000:])
    return result

def decode(path):
    r = ff("-i",path,"-map","0:a:0","-ar",RATE,"-c:a","pcm_f32le","-f","f32le","pipe:1")
    info = r.stderr.decode("utf-8","replace")
    matches = re.findall(r"Audio: pcm_f32le, 48000 Hz, (mono|stereo)", info)
    if not matches:
        raise RuntimeError("Unexpected channel format")
    ch = 1 if matches[-1] == "mono" else 2
    pcm = np.frombuffer(r.stdout,dtype="<f4").reshape(-1,ch)
    if not len(pcm) or not np.isfinite(pcm).all():
        raise RuntimeError("Empty or invalid decoded samples")
    return pcm

def measure(src, out):
    n=min(len(src),len(out))
    a=src[:n].astype(np.float64); b=out[:n].astype(np.float64)
    def rms(x): return float(np.sqrt(np.mean(x*x)))
    ar,br=rms(a),rms(b)
    corr=float(np.sum(a*b)/np.sqrt(np.sum(a*a)*np.sum(b*b))) if ar>1e-8 and br>1e-8 else float(ar<1e-8 and br<1e-8)
    return {
        "source_ms": round(len(src)*1000/RATE,3), "opus_ms":round(len(out)*1000/RATE,3),
        "duration_delta_ms":round(abs(len(src)-len(out))*1000/RATE,3),
        "source_peak":round(float(np.max(np.abs(src))),6),
        "opus_peak":round(float(np.max(np.abs(out))),6),
        "source_clips":int(np.count_nonzero(np.abs(src)>=1.0)),
        "opus_clips":int(np.count_nonzero(np.abs(out)>=1.0)),
        "rms_delta_db":round(20*math.log10(max(br,1e-12)/max(ar,1e-12)),3),
        "correlation":round(corr,6),
    }

def encode(src, dst, bitrate, speech, gain=1):
    raw=(src*gain).astype("<f4",copy=False).tobytes()
    ff("-f","f32le","-ar",RATE,"-ac",src.shape[1],"-i","pipe:0","-map_metadata","-1",
       "-c:a","libopus","-b:a",f"{bitrate}k","-vbr","on","-application","voip" if speech else "audio",
       "-compression_level","10","-fflags","+bitexact","-flags:a","+bitexact","-f","ogg","-y",dst,raw=raw)

def check(metrics, speech):
    return (metrics["duration_delta_ms"]<=20 and abs(metrics["rms_delta_db"])<=1.0
       and metrics["correlation"]>=(0.93 if speech else 0.94)
       and metrics["opus_clips"]<=metrics["source_clips"]
       and metrics["opus_peak"]<=max(1.0,metrics["source_peak"]+0.001))

def process(path, sample=False, replace=False):
    rel=path.relative_to(PUBLIC).as_posix()
    speech="/kanji/" in rel
    raw=path.read_bytes()
    item={"path":rel,"source_bytes":len(raw),"source_sha256":sha(raw),"kind":"speech" if speech else "sfx"}
    try:
        src=decode(path)
        item["channels"]=int(src.shape[1])
        dst=path.with_suffix(".ogg")
        bitrates=([32,48,64] if sample else [48,64]) if speech and src.shape[1]==1 else ([64,80,96] if sample else [80,96])
        if not speech and src.shape[1]==2: bitrates=[64,80,96] if sample else [96]
        if not speech and src.shape[1]==1: bitrates=[48,64,80] if sample else [64,80]
        attempts=[]
        with tempfile.TemporaryDirectory(prefix="fk-opus-") as tmp:
            candidate=pathlib.Path(tmp)/"candidate.ogg"
            selected=None
            for bitrate in bitrates:
                for gain in (1.0, 0.94):
                    encode(src,candidate,bitrate,speech,gain)
                    out=decode(candidate)
                    m=measure(src,out)
                    size=candidate.stat().st_size
                    quality=check(m,speech)
                    economic=(size <= len(raw)*0.90 and len(raw)-size>=512)
                    attempt={"bitrate_kbps":bitrate,"gain":gain,"opus_bytes":size,"quality_pass":quality,"size_pass":economic,**m}
                    attempts.append(attempt)
                    # Slight attenuation is allowed only as a transparent codec-headroom repair.
                    if quality and economic:
                        selected=(attempt,candidate.read_bytes())
                        break
                    if m["opus_clips"]<=m["source_clips"] and m["opus_peak"]<=max(1.0,m["source_peak"]+0.001):
                        break
                if selected and not sample:
                    break
            item["attempts"]=attempts
            if selected:
                attempt, data=selected
                item.update({"status":"eligible",**attempt,"opus_sha256":sha(data)})
                if not sample:
                    if dst.exists() and dst.read_bytes()!=data and not replace:
                        raise RuntimeError("Existing different sidecar; --replace required")
                    if not dst.exists() or dst.read_bytes()!=data:
                        tmpdst=dst.with_suffix(".ogg.part")
                        tmpdst.write_bytes(data)
                        os.replace(tmpdst,dst)
                    item["generated"]=True
            else:
                item["status"]="excluded"
                if dst.exists() and not sample:
                    raise RuntimeError("Excluded path has existing sidecar, manual review required")
    except Exception as exc:
        item.update(status="error",error=str(exc))
    return item

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--sample",action="store_true")
    parser.add_argument("--workers",type=int,default=2)
    parser.add_argument("--replace",action="store_true")
    parser.add_argument("--report",type=pathlib.Path,required=True)
    opt=parser.parse_args()
    files=sorted(PUBLIC.rglob("*.mp3"))
    if opt.sample:
        speech=[f for f in files if "kanji" in f.parts]
        sfx=[f for f in files if "ux_sounds" in f.parts]
        chosen=[]
        for level in range(1,6):
            lvl=[f for f in speech if f"n{level}" in f.parts]
            lvl.sort(key=lambda f:f.stat().st_size)
            chosen.extend([lvl[0],lvl[len(lvl)//2],lvl[-1]])
        sfx.sort(key=lambda f:f.stat().st_size)
        chosen.extend([sfx[0],sfx[len(sfx)//2],sfx[-1],next(f for f in sfx if f.name=="answer_correct.mp3")])
        files=sorted(set(chosen))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1,min(opt.workers,3))) as pool:
        results=[]
        for i,item in enumerate(pool.map(lambda p:process(p,opt.sample,opt.replace),files),1):
            results.append(item)
            if i%50==0 or opt.sample:
                print(i,item["path"],item["status"],flush=True)
    available=[i for i in results if i["status"]=="eligible"]
    report={"ffmpeg":ff("-version").stdout.decode("utf-8","replace").splitlines()[0],
        "sample":opt.sample,"files":len(results),"eligible":len(available),
        "excluded":sum(i["status"]=="excluded" for i in results),
        "errors":sum(i["status"]=="error" for i in results),
        "source_bytes":sum(i["source_bytes"] for i in results),
        "eligible_source_bytes":sum(i["source_bytes"] for i in available),
        "opus_bytes":sum(i["opus_bytes"] for i in available),"items":results}
    opt.report.parent.mkdir(parents=True,exist_ok=True)
    opt.report.write_text(json.dumps(report,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    print({k:v for k,v in report.items() if k!="items"},flush=True)
    if not opt.sample:
        if report["errors"]: raise SystemExit("Audio validation errors; manifest unchanged")
        local=[i["path"] for i in results]
        unavailable=[i["path"] for i in results if i["status"]!="eligible"]
        def array(name,paths): return "export const "+name+" = "+json.dumps(paths,ensure_ascii=False,indent=2)+" as const;\n"
        MANIFEST.write_text("// Generated by tools/generate-audio-opus.py. Paths relative to public.\n"+array("localMp3Paths",local)+array("opusUnavailablePaths",unavailable),encoding="utf-8")
if __name__=="__main__":
    main()
