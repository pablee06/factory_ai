import {NextResponse} from 'next/server';
import {db,getKeys,requireAuth} from '@/lib/server';

const API='https://apihub.agnes-ai.com';
const PRIMARY_MODEL='agnes-video-v2.0';
const RETRY_DELAYS=[15000,30000,60000,90000];
const RETRYABLE=new Set([408,425,429,500,502,503,504,520,522,524]);

async function readJson(response:Response){try{return await response.json()}catch{return {}}}
async function discoverAlternative(apiKey:string){
  const response=await fetch(`${API}/v1/models`,{headers:{Authorization:`Bearer ${apiKey}`},signal:AbortSignal.timeout(15000),cache:'no-store'});
  if(!response.ok) return null;
  const body=await readJson(response);
  const models=Array.isArray(body.data)?body.data.map((m:any)=>String(m.id||m.name||'')):[];
  // Paid Agnes Video 2.5 is deliberately excluded: only switch to the free Flash model.
  const candidates=['agnes-video-2.5-flash'];
  return candidates.find(name=>name!==PRIMARY_MODEL&&models.some((id:string)=>id===name||id.endsWith('/'+name)))||null;
}

export async function POST(_req:Request,{params}:{params:{id:string}}){
  try{
    await requireAuth();
    const k=await getKeys();
    if(!k.AGNES_API_KEY) throw new Error('Agnes AI API-Key fehlt. Bitte unter API & Setup eintragen.');
    const {data:p,error}=await db().from('productions').select('*').eq('id',params.id).single();
    if(error||!p) throw new Error('Produktion nicht gefunden.');
    if(p.agnes_video_id) return NextResponse.json({ok:true,phase:'generating',message:'Agnes AI verarbeitet das Video bereits. Bitte später den Status prüfen.'});
    const previous=p.render_data?.agnesRetry||{};
    const attempts=Number(previous.attempts||0);
    let model=PRIMARY_MODEL;
    let isFallback=false;
    if(attempts>=5){
      if(previous.fallbackAttempted) throw new Error(previous.fallbackError||'Auch das alternative Agnes-Modell ist fehlgeschlagen.');
      const alternative=await discoverAlternative(k.AGNES_API_KEY);
      if(!alternative){
        const message='Agnes AI hat nach fünf Versuchen nicht geantwortet. Die Modellliste der API enthält kein kompatibles alternatives Videomodell. Es wurde kein unbekanntes Modell geraten.';
        await db().from('productions').update({render_data:{...p.render_data,provider:'Agnes AI',agnesRetry:{...previous,fallbackAttempted:true,fallbackError:message}}}).eq('id',params.id);
        throw new Error(message);
      }
      model=alternative;
      isFallback=true;
    }
    const scenes=Array.isArray(p.script?.scenes)?p.script.scenes:[];
    if(!scenes.length) throw new Error('Skript enthält keine Szenen.');
    const prompt=[
      `Create a vertical 9:16 social video for: ${p.script?.title||p.title}.`,
      `Overall concept: ${p.script?.hook||''}.`,
      ...scenes.map((s:any,i:number)=>`Scene ${i+1}: ${s.visual||s.prompt||''}. Visual direction: ${s.prompt||''}.`),
      'Fast-paced social-media editing, coherent visual style, no subtitles, no logos, no watermarks.'
    ].join('\n');
    let response:Response;
    let result:any={};
    try{
      response=await fetch(`${API}/v1/videos`,{method:'POST',headers:{Authorization:`Bearer ${k.AGNES_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify(model==='agnes-video-2.5-flash'?{model,prompt,mode:'text',seconds:'8',size:'720P',aspect_ratio:'9:16',n:1}:{model,prompt,width:768,height:1360,num_frames:433,frame_rate:24}),signal:AbortSignal.timeout(60000)});
      result=await readJson(response);
    }catch(e){
      if(isFallback) throw new Error(`Alternatives Agnes-Modell ${model} nicht erreichbar: ${e instanceof Error?e.message:'Netzwerkfehler'}`);
      const nextAttempt=attempts+1;
      if(nextAttempt>=5){
        await db().from('productions').update({render_data:{provider:'Agnes AI',agnesRetry:{attempts:5,lastError:e instanceof Error?e.message:'Netzwerkfehler',fallbackAttempted:false}}}).eq('id',params.id);
        return NextResponse.json({ok:true,phase:'retry_wait',attempt:5,maxAttempts:5,retryAfterMs:0,message:'Fünf Versuche ausgeschöpft. Prüfe jetzt verfügbare Agnes-Videomodelle.'});
      }
      const delay=RETRY_DELAYS[nextAttempt-1];
      await db().from('productions').update({render_data:{provider:'Agnes AI',agnesRetry:{attempts:nextAttempt,lastError:e instanceof Error?e.message:'Netzwerkfehler',nextAttemptAt:new Date(Date.now()+delay).toISOString(),fallbackAttempted:false}}}).eq('id',params.id);
      return NextResponse.json({ok:true,phase:'retry_wait',attempt:nextAttempt,maxAttempts:5,retryAfterMs:delay,message:`Agnes AI ist vorübergehend nicht erreichbar. Versuch ${nextAttempt}/5 fehlgeschlagen; nächster Versuch nach ${Math.round(delay/1000)} Sekunden.`});
    }
    if(!response!.ok){
      const detail=result.error?.message||result.message||`Agnes AI Fehler (${response!.status})`;
      if(isFallback) throw new Error(`Alternatives Agnes-Modell ${model} ist fehlgeschlagen: ${detail}`);
      const nextAttempt=attempts+1;
      if(!RETRYABLE.has(response!.status)){
        if(response!.status===404||/model.{0,30}(not found|unavailable|unknown)|unknown.{0,20}model/i.test(detail)){
          await db().from('productions').update({render_data:{provider:'Agnes AI',agnesRetry:{attempts:5,lastError:detail,lastStatus:response!.status,fallbackAttempted:false}}}).eq('id',params.id);
          return NextResponse.json({ok:true,phase:'retry_wait',attempt:5,maxAttempts:5,retryAfterMs:0,message:'Das Agnes-Primärmodell ist nicht verfügbar. Prüfe ein kompatibles kostenloses alternatives Videomodell.'});
        }
        throw new Error(detail);
      }
      if(nextAttempt>=5){
        await db().from('productions').update({render_data:{provider:'Agnes AI',agnesRetry:{attempts:5,lastError:detail,lastStatus:response!.status,fallbackAttempted:false}}}).eq('id',params.id);
        return NextResponse.json({ok:true,phase:'retry_wait',attempt:5,maxAttempts:5,retryAfterMs:0,message:'Fünf Versuche ausgeschöpft. Prüfe jetzt verfügbare Agnes-Videomodelle.'});
      }
      const delay=RETRY_DELAYS[nextAttempt-1];
      await db().from('productions').update({render_data:{provider:'Agnes AI',agnesRetry:{attempts:nextAttempt,lastError:detail,lastStatus:response!.status,nextAttemptAt:new Date(Date.now()+delay).toISOString(),fallbackAttempted:false}}}).eq('id',params.id);
      return NextResponse.json({ok:true,phase:'retry_wait',attempt:nextAttempt,maxAttempts:5,retryAfterMs:delay,message:`Agnes AI meldet ${response!.status}. Versuch ${nextAttempt}/5 fehlgeschlagen; nächster Versuch nach ${Math.round(delay/1000)} Sekunden.`});
    }
    const videoId=result.video_id||result.id;
    if(!videoId) throw new Error('Agnes AI hat keine Video-ID zurückgegeben.');
    const retryInfo=isFallback?{...previous,fallbackAttempted:true,fallbackModel:model}: {attempts:0};
    const {error:updateError}=await db().from('productions').update({status:'video_generating',agnes_video_id:videoId,render_data:{provider:'Agnes AI',model,request:result,agnesRetry:retryInfo}}).eq('id',params.id);
    if(updateError) throw updateError;
    return NextResponse.json({ok:true,phase:'generating',videoId,model,message:isFallback?`Primärmodell ausgefallen. Alternatives Agnes-Modell ${model} gestartet.`:'Video-Generierung gestartet. Agnes AI erzeugt zunächst einen Clip von ungefähr 18 Sekunden.'});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Fehler'},{status:400});}
}
