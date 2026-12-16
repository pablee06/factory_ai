import {NextRequest,NextResponse} from 'next/server';
import {db,requireAuth} from '@/lib/server';
export async function POST(req:NextRequest,{params}:{params:{id:string}}){
  try{
    await requireAuth();const body=await req.json();const videoUrl=String(body.videoUrl||'');const motionPrompt=String(body.motionPrompt||'').slice(0,4000);const imagePrompt=String(body.imagePrompt||'').slice(0,4000);
    if(!/^https:\/\//i.test(videoUrl))throw new Error('Ungültige Video-URL.');
    const client=db();const {data:p,error:readError}=await client.from('productions').select('id,render_data').eq('id',params.id).single();
    if(readError||!p)throw new Error('Produktion nicht gefunden.');
    const {error}=await client.from('productions').update({status:'ready_for_review',video_url:videoUrl,render_data:{...(p.render_data||{}),provider:'FLUX.1 Schnell + Wan 2.2 · Hugging Face Spaces',image_prompt:imagePrompt,motion_prompt:motionPrompt,completed_at:new Date().toISOString()}}).eq('id',params.id);
    if(error)throw error;return NextResponse.json({ok:true,status:'ready_for_review',message:'Wan-2.2-Clip gespeichert.'});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Fehler'},{status:400});}
}
