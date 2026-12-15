from pathlib import Path
p=Path('/mnt/data/atf115/app/page.tsx')
s=p.read_text()
s=s.replace("import{useEffect,useState}from'react';", "import{useEffect,useRef,useState}from'react';")
s=s.replace("Search,Settings,ShieldCheck,Sparkles,TrendingUp,Video,WandSparkles,X", "Search,Settings,ShieldCheck,Sparkles,TrendingUp,Video,WandSparkles,X,Scissors,Upload,Download")
s=s.replace("const APP_VERSION='1.1.5';", "const APP_VERSION='1.1.6';")
s=s.replace("const[tab,setTab]=useState('overview'),[trends", "const[tab,setTab]=useState('overview'),[cutterTrend,setCutterTrend]=useState<Trend|null>(null),[trends")
old="{notice&&<div className=\"notice\"><CheckCircle2 size={17}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}{error&&<div className=\"alert\">{error}<button onClick={()=>setError('')}><X size={15}/></button></div>}"
new=old+"{cutterTrend&&<VideoCutter trend={cutterTrend} defaultDuration={Number(duration)} onClose={()=>setCutterTrend(null)}/>}"
s=s.replace(old,new)
oldbtn="<button className=\"primary small\" onClick={()=>idea(t)} disabled={loading}><WandSparkles size={14}/> Reel-Idee</button>"
newbtn="<div className=\"trend-actions\">{t.source==='YouTube'&&<button className=\"secondary small\" onClick={()=>setCutterTrend(t)}><Scissors size={14}/> Video in Reels schneiden</button>}<button className=\"primary small\" onClick={()=>idea(t)} disabled={loading}><WandSparkles size={14}/> Reel-Idee</button></div>"
s=s.replace(oldbtn,newbtn)
# Add component before Stat
marker="function Stat({label,value,hint,icon:Icon}:any)"
component=r'''function VideoCutter({trend,defaultDuration,onClose}:{trend:Trend,defaultDuration:number,onClose:()=>void}){
 const [file,setFile]=useState<File|null>(null),[clipLength,setClipLength]=useState(defaultDuration||30),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[clips,setClips]=useState<{name:string,url:string}[]>([]);
 const inputRef=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>{clips.forEach(c=>URL.revokeObjectURL(c.url))},[clips]);
 async function cut(){
  if(!file)return;
  if(typeof MediaRecorder==='undefined'){setError('Dein Browser unterstützt den Videoschnitt nicht. Bitte Chrome oder Edge am PC verwenden.');return}
  setBusy(true);setError('');setClips(c=>{c.forEach(x=>URL.revokeObjectURL(x.url));return []});
  let video:HTMLVideoElement|undefined, raf=0;
  try{
   const sourceUrl=URL.createObjectURL(file);video=document.createElement('video');video.src=sourceUrl;video.muted=false;video.playsInline=true;video.preload='auto';
   await new Promise<void>((resolve,reject)=>{video!.onloadedmetadata=()=>resolve();video!.onerror=()=>reject(new Error('Die Videodatei konnte nicht gelesen werden.'));});
   const duration=video.duration;if(!Number.isFinite(duration)||duration<=0)throw new Error('Die Videolänge konnte nicht erkannt werden.');
   const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas ist in diesem Browser nicht verfügbar.');
   const canvasStream=canvas.captureStream(30);let audioTracks:MediaStreamTrack[]=[];
   try{const sourceStream=(video as any).captureStream?.()||(video as any).mozCaptureStream?.();if(sourceStream)audioTracks=sourceStream.getAudioTracks()}catch{}
   const stream=new MediaStream([...canvasStream.getVideoTracks(),...audioTracks]);
   const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(x=>MediaRecorder.isTypeSupported(x));
   if(!mime)throw new Error('Dein Browser kann kein passendes Videoformat erstellen. Bitte Chrome oder Edge verwenden.');
   const count=Math.ceil(duration/clipLength);if(count>40)throw new Error('Das Video würde mehr als 40 Clips erzeugen. Bitte eine längere Clipdauer wählen.');
   const made:{name:string,url:string}[]=[];
   for(let i=0;i<count;i++){
    const start=i*clipLength,end=Math.min(start+clipLength,duration),length=end-start;
    setProgress(`Schneide Reel ${i+1} von ${count} …`);
    await new Promise<void>((resolve,reject)=>{const done=()=>resolve();video!.onseeked=done;video!.currentTime=start;if(Math.abs(video!.currentTime-start)<0.05)resolve();});
    const draw=()=>{if(!video||video!.paused&&video!.currentTime>=end)return;const vw=video!.videoWidth,vh=video!.videoHeight;if(vw&&vh){const scale=Math.max(1080/vw,1920/vh),sw=1080/scale,sh=1920/scale,sx=(vw-sw)/2,sy=(vh-sh)/2;ctx!.drawImage(video!,sx,sy,sw,sh,0,0,1080,1920)}raf=requestAnimationFrame(draw)};
    const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4500000});const chunks:BlobPart[]=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const stopped=new Promise<void>((resolve,reject)=>{recorder.onstop=()=>resolve();recorder.onerror=()=>reject(new Error('Fehler beim Aufzeichnen eines Clips.'))});
    draw();recorder.start(250);await video.play();await new Promise(r=>setTimeout(r,length*1000));video.pause();recorder.stop();await stopped;cancelAnimationFrame(raf);
    const blob=new Blob(chunks,{type:mime});made.push({name:`${file.name.replace(/\.[^.]+$/,'')}-reel-${String(i+1).padStart(2,'0')}.webm`,url:URL.createObjectURL(blob)});
   }
   setClips(made);setProgress(`${made.length} Reels fertig. Du kannst sie einzeln herunterladen.`);URL.revokeObjectURL(sourceUrl);
  }catch(e:any){setError(e?.message||'Der Videoschnitt ist fehlgeschlagen.');setProgress('')}
  finally{if(video){video.pause();video.removeAttribute('src');video.load()}setBusy(false)}
 }
 return <div className="cutter-backdrop"><section className="cutter-panel"><div className="cutter-head"><div><small>VIDEO WORKSHOP</small><h3><Scissors size={19}/> YouTube-Video in Reels schneiden</h3><p>{trend.title}</p></div><button className="icon-btn" onClick={onClose}><X size={17}/></button></div><div className="cutter-note"><b>Wichtig:</b> YouTube stellt über die Such-API keine Videodatei bereit. Lade deshalb die Originaldatei hoch, wenn du die Rechte zur Bearbeitung besitzt. Ein Link allein kann nicht automatisch heruntergeladen werden.</div><div className="cutter-controls"><input ref={inputRef} type="file" accept="video/*" onChange={e=>{setFile(e.target.files?.[0]||null);setClips([]);setError('');setProgress('')}}/><button className="secondary" onClick={()=>inputRef.current?.click()} disabled={busy}><Upload size={16}/> Videodatei auswählen</button><span>{file?`${file.name} · ${(file.size/1024/1024).toFixed(1)} MB`:'Noch keine Datei ausgewählt'}</span><label>Clip-Länge<select value={clipLength} onChange={e=>setClipLength(Number(e.target.value))} disabled={busy}><option value={30}>30 Sekunden</option><option value={45}>45 Sekunden</option><option value={60}>60 Sekunden</option></select></label><button className="primary" onClick={cut} disabled={!file||busy}><Scissors size={16}/>{busy?'Schneide Video …':'Reels erstellen'}</button></div>{busy&&<p className="cutter-progress">{progress}</p>}{error&&<p className="cutter-error">{error}</p>}{clips.length>0&&<div className="clip-results"><b>{clips.length} fertige Clips</b>{clips.map((c,i)=><div className="clip-result" key={c.url}><span>Reel {i+1}</span><a className="secondary small" href={c.url} download={c.name}><Download size={14}/> Herunterladen</a></div>)}</div>}<p className="cutter-foot">Der Schnitt läuft lokal in deinem Browser. Die Videodatei wird nicht an AI Trend Factory oder einen externen Dienst hochgeladen. Ausgabeformat: WebM, Hochformat 9:16.</p></section></div>
}

'''
s=s.replace(marker,component+marker)
p.write_text(s)

pkg=Path('/mnt/data/atf115/package.json')
s=pkg.read_text().replace('"version": "1.1.5"','"version": "1.1.6"')
pkg.write_text(s)
css=Path('/mnt/data/atf115/app/globals.css')
s=css.read_text()
s += r'''
.trend-actions{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.filter-hint{margin:12px 0 0;color:var(--muted);font-size:10px}.cutter-backdrop{position:fixed;inset:0;z-index:50;background:#02050bdc;display:grid;place-items:center;padding:20px;overflow:auto}.cutter-panel{width:min(720px,100%);max-height:90vh;overflow:auto;background:#101722;border:1px solid #304052;border-radius:15px;padding:22px;box-shadow:0 25px 90px #000b}.cutter-head{display:flex;justify-content:space-between;gap:15px;align-items:flex-start}.cutter-head small{font:9px 'DM Mono';color:var(--cyan);letter-spacing:1.2px}.cutter-head h3{display:flex;align-items:center;gap:8px;margin:8px 0;font-size:17px}.cutter-head h3 svg{color:var(--cyan)}.cutter-head p{margin:0 0 17px;color:var(--muted);font-size:11px}.cutter-note{background:#282216;border:1px solid #66512e;border-radius:8px;padding:12px;color:#e5c994;font-size:11px;line-height:1.6}.cutter-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:18px}.cutter-controls input[type=file]{display:none}.cutter-controls>span{font-size:10px;color:var(--muted);flex:1;min-width:140px}.cutter-controls label{font-size:10px;color:var(--muted);display:flex;align-items:center;gap:8px}.cutter-controls select{background:#0b111b;color:var(--text);border:1px solid #29374a;border-radius:7px;padding:9px}.cutter-progress{color:var(--cyan);font-size:11px}.cutter-error{color:#ff9b9b;font-size:11px}.clip-results{margin-top:17px;border-top:1px solid var(--line);padding-top:15px}.clip-results>b{font-size:12px}.clip-result{display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid #202b39;font-size:11px}.cutter-foot{font-size:10px;line-height:1.6;color:var(--muted);margin:18px 0 0}@media(max-width:600px){.cutter-panel{padding:16px}.cutter-controls{align-items:stretch;flex-direction:column}.cutter-controls>*{width:100%;justify-content:center}.clip-result{gap:10px}}
'''
css.write_text(s)
ch=Path('/mnt/data/atf115/CHANGELOG.md')
ch.write_text(ch.read_text()+'''\n\n## 1.1.6\n- Add a browser-based video cutter to YouTube trend cards.\n- Users can select an authorized local video file and split it into 30, 45, or 60-second vertical 9:16 WebM clips.\n- Processing stays in the browser; clips can be downloaded individually.\n- YouTube API links are not downloaded automatically because the Data API does not provide video files.\n''')
