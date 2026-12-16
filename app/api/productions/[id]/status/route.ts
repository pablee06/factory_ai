import {NextResponse} from 'next/server';
import {db,requireAuth} from '@/lib/server';
export async function GET(_r:Request,{params}:{params:{id:string}}){try{await requireAuth();const {data:p,error}=await db().from('productions').select('status,video_url,render_data').eq('id',params.id).single();if(error||!p)throw new Error('Produktion nicht gefunden.');return NextResponse.json({status:p.status,videoUrl:p.video_url,provider:p.render_data?.provider||null});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Fehler'},{status:400});}}
