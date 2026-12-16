#!/usr/bin/env python3
"""GitHub Actions worker for AI Trend Factory. Processes videos the user is authorized to edit."""
import json, os, re, shutil, subprocess, sys, zipfile
from pathlib import Path
from urllib.parse import urlparse
import requests
import yt_dlp
from faster_whisper import WhisperModel
import imageio_ffmpeg

WORK = Path('cloud-work').resolve()
WORK.mkdir(exist_ok=True)
FFMPEG = shutil.which('ffmpeg') or imageio_ffmpeg.get_ffmpeg_exe()


def run(cmd):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace')
    if p.returncode:
        raise RuntimeError((p.stderr or p.stdout)[-3500:] or 'Videoverarbeitung fehlgeschlagen.')
    return p.stdout


def validate_url(url):
    parsed = urlparse(url)
    host = (parsed.hostname or '').lower()
    if parsed.scheme != 'https' or not (host == 'youtu.be' or host == 'youtube.com' or host.endswith('.youtube.com')):
        raise ValueError('Bitte einen gültigen HTTPS-YouTube-Link verwenden.')


def select_clips(transcript, duration, clip_seconds, api_key):
    prompt = (
        'Du bist ein professioneller Short-Form-Video-Editor. Wähle aus dem Transkript bis zu 8 eigenständige, '
        'spannende Reels. Jeder Clip braucht einen starken Einstieg und muss inhaltlich verständlich sein. '
        'Bevorzuge überraschende Aussagen, konkrete Tipps, Humor, Konflikte, Emotionen und Mini-Geschichten. '
        'Vermeide Werbung und Wiederholungen. Gib ausschließlich JSON zurück: '
        '{"clips":[{"start":0,"end":30,"title":"Titel","hook":"Hook","reason":"Begründung","score":90}]}. '
        f'Maximale Länge {clip_seconds} Sekunden. Videolänge {duration:.1f} Sekunden. '
        'Zeitbereiche müssen innerhalb der Videolänge liegen und dürfen nicht mitten im Satz beginnen oder enden.\nTRANSKRIPT:\n'
        + transcript[:45000]
    )
    if api_key:
        try:
            r = requests.post(
                'https://generativelanguage.googleapis.com/v1/interactions',
                headers={'Content-Type': 'application/json', 'x-goog-api-key': api_key},
                json={'model': 'models/gemini-3.5-flash-lite', 'input': prompt, 'store': False},
                timeout=90,
            )
            r.raise_for_status()
            data = r.json()
            output = '\n'.join(part.get('text', '') for step in data.get('steps', []) if step.get('type') == 'model_output' for part in step.get('content', []) if part.get('type') == 'text')
            cleaned = re.sub(r'^```(?:json)?\s*|\s*```$', '', output.strip(), flags=re.I)
            parsed = json.loads(cleaned[cleaned.find('{'):cleaned.rfind('}') + 1])
            clips = parsed.get('clips', [])
            if clips:
                return clips, 'Gemini 3.5 Flash Lite'
        except Exception as exc:
            print(f'Gemini-Auswahl nicht verfügbar, Ersatzlogik wird verwendet: {exc}')

    rows = []
    for seg in transcript_segments:
        text = seg['text']
        score = min(98, 45 + min(25, len(text.split()) * 1.2) + sum(5 for word in ['unglaublich','geheim','fehler','problem','lösung','wichtig','warum','beste','überrasch','tatsächlich','geld','kostenlos'] if word in text.lower()))
        rows.append((score, seg))
    rows.sort(key=lambda x: x[0], reverse=True)
    clips = []
    for score, seg in rows:
        start = max(0, seg['start'] - 4)
        end = min(duration, seg['end'] + 8, start + clip_seconds)
        if end - start < 12 or any(abs(c['start'] - start) < clip_seconds * .7 for c in clips):
            continue
        clips.append({'start': start, 'end': end, 'title': seg['text'][:65] or 'Highlight', 'hook': seg['text'][:100], 'reason': 'Automatisch anhand des Transkripts ausgewählt', 'score': round(score)})
        if len(clips) == 8:
            break
    return sorted(clips, key=lambda x: x['start']), 'Kostenlose Ersatzlogik'


def srt_time(seconds):
    ms = int(max(0, seconds) * 1000)
    h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'


def write_srt(segments, start, end, path):
    words = []
    for seg in segments:
        for word in seg.words or []:
            a, b, txt = float(word.start), float(word.end), str(word.word).strip()
            if txt and b > start and a < end:
                words.append((max(a, start) - start, min(b, end) - start, txt))
    chunks, current = [], []
    for word in words:
        current.append(word)
        if len(current) >= 5 or word[2].endswith(('.', '?', '!', ':')):
            chunks.append(current); current = []
    if current: chunks.append(current)
    lines = []
    for i, chunk in enumerate(chunks, 1):
        text = ' '.join(x[2] for x in chunk).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
        lines += [str(i), f'{srt_time(chunk[0][0])} --> {srt_time(chunk[-1][1])}', text, '']
    path.write_text('\n'.join(lines), encoding='utf-8')


def main():
    url = os.environ.get('VIDEO_URL', '').strip()
    clip_seconds = int(os.environ.get('CLIP_SECONDS', '30'))
    validate_url(url)
    if clip_seconds not in (30, 45, 60):
        raise ValueError('Clip-Länge muss 30, 45 oder 60 Sekunden betragen.')

    source_dir = WORK / 'source'; source_dir.mkdir(parents=True, exist_ok=True)
    print('Lade das Video in der GitHub-Cloud herunter …')
    opts = {
        'outtmpl': str(source_dir / 'source.%(ext)s'),
        'format': 'bv*[height<=1080]+ba/b[height<=1080]',
        'merge_output_format': 'mp4', 'ffmpeg_location': FFMPEG,
        'noplaylist': True, 'quiet': True, 'no_warnings': True,
        'max_filesize': 2 * 1024 * 1024 * 1024, 'socket_timeout': 30,
        'retries': 2, 'fragment_retries': 2,
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
    videos = [p for p in source_dir.iterdir() if p.is_file() and p.name.startswith('source.') and p.suffix.lower() not in ('.json', '.part')]
    if not videos:
        raise RuntimeError('Download abgeschlossen, aber keine Videodatei gefunden.')
    video = videos[0]
    duration = float(info.get('duration') or 0)
    if duration <= 0 or duration > 7200:
        raise RuntimeError('Video ist länger als zwei Stunden oder die Länge konnte nicht erkannt werden.')

    audio = source_dir / 'audio.wav'
    print('Extrahiere Audio und starte Whisper …')
    run([FFMPEG, '-y', '-i', str(video), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', str(audio)])
    model = WhisperModel('tiny', device='cpu', compute_type='int8')
    segments_iter, language = model.transcribe(str(audio), language=None, word_timestamps=True, vad_filter=True, beam_size=3)
    global transcript_segments
    transcript_segments = []
    for seg in segments_iter:
        transcript_segments.append({'start': float(seg.start), 'end': float(seg.end), 'text': seg.text.strip(), 'words': seg.words or []})
    if not transcript_segments:
        raise RuntimeError('Whisper hat keine verständliche Sprache erkannt. Für Videos ohne Sprache ist die automatische Textauswahl nicht verfügbar.')
    transcript = '\n'.join(f"[{s['start']:.1f}-{s['end']:.1f}] {s['text']}" for s in transcript_segments)

    print('KI sucht die stärksten Videostellen …')
    clips, selection_model = select_clips(transcript, duration, clip_seconds, os.environ.get('GEMINI_API_KEY', ''))
    clips = [c for c in clips if 0 <= float(c.get('start', -1)) < float(c.get('end', 0)) <= duration and float(c.get('end', 0)) - float(c.get('start', 0)) <= clip_seconds + 2]
    if not clips:
        raise RuntimeError('Es wurden keine geeigneten Clips gefunden.')

    output_dir = Path('reels-output'); output_dir.mkdir(exist_ok=True)
    manifest = {'source_title': info.get('title', 'YouTube-Video'), 'duration': duration, 'language': getattr(language, 'language', 'unknown'), 'selection_model': selection_model, 'clips': []}
    print(f'Erstelle {len(clips)} MP4-Reels mit Untertiteln …')
    for index, clip in enumerate(clips[:8], 1):
        start, end = float(clip['start']), float(clip['end'])
        srt = output_dir / f'reel-{index:02}.srt'
        write_srt(transcript_segments, start, end, srt)
        target = output_dir / f'reel-{index:02}.mp4'
        sub = str(srt.resolve()).replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
        vf = f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,subtitles='{sub}':force_style='FontName=Liberation Sans,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=1,Alignment=2,MarginV=150,Bold=1'"
        run([FFMPEG, '-y', '-ss', str(start), '-i', str(video), '-t', str(end-start), '-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', str(target)])
        manifest['clips'].append({'filename': target.name, 'title': str(clip.get('title') or f'Reel {index}'), 'start': start, 'end': end, 'score': int(clip.get('score') or 0), 'reason': str(clip.get('reason') or ''), 'hook': str(clip.get('hook') or '')})

    (output_dir / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    with zipfile.ZipFile('reels-result.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in output_dir.iterdir():
            if path.is_file(): archive.write(path, arcname=path.name)
    print('FERTIG: reels-result.zip wurde erstellt.')


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(f'FEHLER: {exc}', file=sys.stderr)
        raise
