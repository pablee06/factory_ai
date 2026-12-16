import {NextResponse} from 'next/server';
import {requireAuth} from '@/lib/server';
export async function POST(){try{await requireAuth();return NextResponse.json({error:'Die Agnes-Integration wurde durch Wan 2.2 ersetzt. Starte den Clip über „KI-Bild erstellen & animieren“ in deinen Produktionen.'},{status:410});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Fehler'},{status:400});}}
