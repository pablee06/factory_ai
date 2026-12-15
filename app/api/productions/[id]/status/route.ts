import {NextResponse} from 'next/server';
import {db,getKeys,requireAuth} from '@/lib/server';

export async function GET(_r:Request,{params}:{params:{id:string}}){
  try{
    await requireAuth();
    const k=await getKeys();
    const {data:p,error}=await db().from('productions').select('*').eq('id',params.id).single();
    if(error||!p) throw new Error('Produktion nicht gefunden.');
    if(p.status==='video_generating'&&p.agnes_video_id){
      if(!k.AGNES_API_KEY) throw new Error('Agnes AI API-Key fehlt.');
      const u=new URL('https://apihub.agnes-ai.com/agnesapi');
      u.searchParams.set('video_id',p.agnes_video_id);
      u.searchParams.set('model_name','agnes-video-v2.0');
      const r=await fetch(u,{headers:{Authorization:`Bearer ${k.AGNES_API_KEY}`},signal:AbortSignal.timeout(30000)});
      const j=await r.json();
      if(!r.ok) throw new Error(j.error?.message||j.message||`Agnes AI Statusfehler (${r.status})`);
      const status=String(j.status||'').toLowerCase();
      if(['completed','complete','succeeded','success','done'].includes(status)){
        const videoUrl=j.url||j.remixed_from_video_id;
        if(!videoUrl) throw new Error('Agnes meldet ein fertiges Video, liefert aber keine Video-URL.');
        await db().from('productions').update({status:'ready_for_review',video_url:videoUrl,render_data:{provider:'Agnes AI',result:j}}).eq('id',params.id);
        return NextResponse.json({status:'ready_for_review',videoUrl,message:'Video fertig. Hinweis: Der kostenlose Generierungsclip ist ungefähr 18 Sekunden lang.'});
      }
      if(['failed','error','cancelled'].includes(status)){
        await db().from('productions').update({status:'failed',render_data:{provider:'Agnes AI',result:j}}).eq('id',params.id);
        return NextResponse.json({status:'failed',error:j.error||'Agnes AI konnte das Video nicht erstellen.'});
      }
      return NextResponse.json({status:'video_generating',progress:j.progress??null,message:`Video wird generiert${j.progress!=null?` (${j.progress} %)`:'...'}`});
    }
    return NextResponse.json({status:p.status,videoUrl:p.video_url});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Fehler'},{status:400});}
}
