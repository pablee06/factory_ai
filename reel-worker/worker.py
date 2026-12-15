import os, re, uuid, json, shutil, subprocess, tempfile
from pathlib import Path
from typing import Any
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, HttpUrl
import yt_dlp
from faster_whisper import WhisperModel
import imageio_ffmpeg

ROOT=Path(__file__).resolve().parent
DATA=ROOT/'work'; DATA.mkdir(exist_ok=True)
FFMPEG=imageio_ffmpeg.get_ffmpeg_exe()
app=FastAPI(title='AI Trend Factory Free Reel Worker')
app.add_middleware(CORSMiddleware,allow_origin_regex=r'https://([a-z0-9-]+\.)?vercel\.app|https?://(localhost|127\.0\.0\.1)(:\d+)?',allow_methods=['GET','POST','OPTIONS'],allow_headers=['Content-Type'])
app.mount('/files',StaticFiles(directory=str(DATA)),name='files')
model=None

def run(cmd):
 p=subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf-8',errors='replace')
 if p.returncode: raise RuntimeError((p.stderr or p.stdout)[-2500:] or 'FFmpeg fehlgeschlagen')
 return p.stdout

def ffprobe_duration(path):
 out=run([FFMPEG,'-i',str(path),'-f','null','-'])
 m=re.search(r'Duration: (\d+):(\d+):(\d+(?:\.\d+)?)',out)
 if not m: 
  # ffmpeg prints duration to stderr; run() may raise for null output; duration is parsed separately in analyze
  return 0
 return int(m.group(1))*3600+int(m.group(2))*60+float(m.group(3))

class Analyze(BaseModel):
 url:str
 clip_seconds:int=30
class Render(BaseModel):
 source_id:str
 clips:list[dict[str,Any]]
 segments:list[dict[str,Any]]

@app.get('/health')
def health(): return {'ok':True,'worker':'AI Trend Factory Free Reel Worker','whisper':'faster-whisper tiny (lazy load)'}

@app.post('/analyze')
def analyze(data:Analyze):
 if not data.url.startswith(('https://','http://')): raise HTTPException(400,'Bitte einen gültigen Video-Link einfügen.')
 source_id=uuid.uuid4().hex; folder=DATA/source_id; folder.mkdir()
 opts={'outtmpl':str(folder/'source.%(ext)s'),'format':'bv*[height<=1080]+ba/b[height<=1080]','merge_output_format':'mp4','ffmpeg_location':FFMPEG,'noplaylist':True,'quiet':True,'no_warnings':True,'max_filesize':2*1024*1024*1024,'socket_timeout':30,'retries':2}
 try:
  with yt_dlp.YoutubeDL(opts) as ydl: info=ydl.extract_info(data.url,download=True)
  files=[x for x in folder.iterdir() if x.is_file() and x.name.startswith('source.') and x.suffix.lower() not in ['.json']]
  if not files: raise RuntimeError('Download abgeschlossen, aber keine Videodatei gefunden.')
  video=files[0]
  duration=float(info.get('duration') or 0)
  if duration<=0 or duration>7200: raise RuntimeError('Videolänge konnte nicht erkannt werden oder Video ist länger als 2 Stunden.')
  audio=folder/'audio.wav'
  run([FFMPEG,'-y','-i',str(video),'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',str(audio)])
  global model
  if model is None: model=WhisperModel('tiny',device='cpu',compute_type='int8')
  segs,info_lang=model.transcribe(str(audio),language=None,word_timestamps=True,vad_filter=True,beam_size=3)
  result=[]
  for seg in segs:
   words=[]
   for word in (seg.words or []): words.append({'start':float(word.start),'end':float(word.end),'word':word.word})
   result.append({'start':float(seg.start),'end':float(seg.end),'text':seg.text.strip(),'words':words})
  if not result: raise RuntimeError('Whisper konnte keine Sprache erkennen. Bei Videos ohne Sprache kann keine KI-Textauswahl erstellt werden.')
  (folder/'meta.json').write_text(json.dumps({'video':video.name,'duration':duration},ensure_ascii=False),encoding='utf-8')
  return {'source_id':source_id,'duration':duration,'language':info_lang.language,'segments':result,'transcript':' '.join(x['text'] for x in result)}
 except Exception as e:
  shutil.rmtree(folder,ignore_errors=True)
  raise HTTPException(500,str(e))

def srt_time(seconds):
 ms=int(max(0,seconds)*1000); h=ms//3600000; ms%=3600000; m=ms//60000; ms%=60000; s=ms//1000; ms%=1000
 return f'{h:02}:{m:02}:{s:02},{ms:03}'

def make_srt(segments,start,end,path):
 words=[]
 for seg in segments:
  for w in seg.get('words') or []:
   a=float(w.get('start',0)); b=float(w.get('end',a+.2)); txt=str(w.get('word','')).strip()
   if txt and b>start and a<end: words.append((max(a,start)-start,min(b,end)-start,txt))
 chunks=[]; cur=[]
 for item in words:
  cur.append(item)
  if len(cur)>=5 or item[2].endswith(('.', '?','!',':')):
   chunks.append(cur);cur=[]
 if cur:chunks.append(cur)
 lines=[]
 for i,ch in enumerate(chunks,1):
  text=' '.join(x[2] for x in ch).replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')
  lines += [str(i),f'{srt_time(ch[0][0])} --> {srt_time(ch[-1][1])}',text,'']
 path.write_text('\n'.join(lines),encoding='utf-8')

@app.post('/render')
def render(data:Render):
 folder=DATA/data.source_id
 if not folder.exists() or not (folder/'meta.json').exists(): raise HTTPException(404,'Die Quelldatei ist nicht mehr vorhanden. Bitte Analyse erneut starten.')
 meta=json.loads((folder/'meta.json').read_text(encoding='utf-8')); video=folder/meta['video']; out=[]
 for i,c in enumerate(data.clips[:8],1):
  start=max(0,float(c.get('start',0))); end=min(float(meta['duration']),float(c.get('end',0)))
  if end<=start+5: continue
  title=str(c.get('title') or f'Reel {i}')
  srt=folder/f'clip-{i:02}.srt'; make_srt(data.segments,start,end,srt)
  target=folder/f'reel-{i:02}.mp4'
  sub=str(srt).replace('\\','/').replace(':','\\:').replace("'","\\'")
  vf=f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,subtitles='{sub}':force_style='FontName=Arial,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=1,Alignment=2,MarginV=150,Bold=1'"
  try:
   run([FFMPEG,'-y','-ss',str(start),'-i',str(video),'-t',str(end-start),'-vf',vf,'-c:v','libx264','-preset','veryfast','-crf','22','-c:a','aac','-b:a','160k','-movflags','+faststart',str(target)])
  except Exception as e:
   raise HTTPException(500,f'Rendern von Clip {i} fehlgeschlagen: {e}')
  out.append({'title':title,'filename':target.name,'url':f'/files/{data.source_id}/{target.name}','start':start,'end':end,'score':c.get('score',0)})
 if not out: raise HTTPException(400,'Keine gültigen Clip-Zeitbereiche erhalten.')
 return {'clips':out}
