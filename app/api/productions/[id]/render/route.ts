import {NextResponse} from 'next/server';
import {db,getKeys,requireAuth} from '@/lib/server';

const API='https://apihub.agnes-ai.com';
export async function POST(_req:Request,{params}:{params:{id:string}}){
  try{
    await requireAuth();
    const k=await getKeys();
    if(!k.AGNES_API_KEY) throw new Error('Agnes AI API-Key fehlt. Bitte unter API & Setup eintragen.');
    const {data:p,error}=await db().from('productions').select('*').eq('id',params.id).single();
    if(error||!p) throw new Error('Produktion nicht gefunden.');
    if(p.agnes_video_id) return NextResponse.json({ok:true,phase:'generating',message:'Die kostenlose Video-KI arbeitet bereits. Bitte später den Status prüfen.'});
    const scenes=Array.isArray(p.script?.scenes)?p.script.scenes:[];
    if(!scenes.length) throw new Error('Skript enthält keine Szenen.');
    const prompt=[
      `Create a vertical 9:16 social video for: ${p.script?.title||p.title}.`,
      `Overall concept: ${p.script?.hook||''}.`,
      ...scenes.map((s:any,i:number)=>`Scene ${i+1}: ${s.visual||s.prompt||''}. Visual direction: ${s.prompt||''}.`),
      'Fast-paced social-media editing, coherent visual style, no subtitles, no logos, no watermarks.'
    ].join('\n');
    // Agnes currently supports at most 441 frames (18.375 seconds at 24 fps).
    const response=await fetch(`${API}/v1/videos`,{method:'POST',headers:{Authorization:`Bearer ${k.AGNES_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model:'agnes-video-v2.0',prompt,width:768,height:1360,num_frames:433,frame_rate:24}),signal:AbortSignal.timeout(60000)});
    const result=await response.json();
    if(!response.ok) throw new Error(result.error?.message||result.message||`Agnes AI Fehler (${response.status})`);
    const videoId=result.video_id||result.id;
    if(!videoId) throw new Error('Agnes AI hat keine Video-ID zurückgegeben.');
    const {error:updateError}=await db().from('productions').update({status:'video_generating',agnes_video_id:videoId,render_data:{provider:'Agnes AI',request:result}}).eq('id',params.id);
    if(updateError) throw updateError;
    return NextResponse.json({ok:true,phase:'generating',videoId,message:'Video-Generierung gestartet. Das kostenlose Modell erzeugt zunächst einen Clip von ungefähr 18 Sekunden.'});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Fehler'},{status:400});}
}
