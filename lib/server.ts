import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { cookies } from 'next/headers';

export const KEY_NAMES = ['GEMINI_API_KEY','YOUTUBE_API_KEY','SERPAPI_KEY','AGNES_API_KEY','META_ACCESS_TOKEN','META_IG_USER_ID','META_GRAPH_VERSION'] as const;
export type KeyName = typeof KEY_NAMES[number];
export function db(){ const url=process.env.NEXT_PUBLIC_SUPABASE_URL; const key=process.env.SUPABASE_SERVICE_ROLE_KEY; if(!url||!key) throw new Error('Supabase ist noch nicht eingerichtet. NEXT_PUBLIC_SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY fehlen.'); return createClient(url,key,{auth:{persistSession:false}}); }
function encryptionKey(){ const k=process.env.ENCRYPTION_KEY||''; if(!/^[a-f0-9]{64}$/i.test(k)) throw new Error('ENCRYPTION_KEY muss aus genau 64 Hex-Zeichen bestehen.'); return Buffer.from(k,'hex'); }
export function encrypt(value:string){const iv=crypto.randomBytes(12);const c=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv);const data=Buffer.concat([c.update(value,'utf8'),c.final()]);return [iv.toString('hex'),c.getAuthTag().toString('hex'),data.toString('hex')].join(':');}
export function decrypt(value:string){const [iv,tag,data]=value.split(':');const d=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'hex'));d.setAuthTag(Buffer.from(tag,'hex'));return Buffer.concat([d.update(Buffer.from(data,'hex')),d.final()]).toString('utf8');}
export async function getKeys():Promise<Partial<Record<KeyName,string>>>{const {data,error}=await db().from('app_secrets').select('name,value');if(error)throw error;const out:Partial<Record<KeyName,string>>={};for(const row of data||[]){if((KEY_NAMES as readonly string[]).includes(row.name))out[row.name as KeyName]=decrypt(row.value);}return out;}
export async function saveKeys(values:Partial<Record<KeyName,string>>){const rows=Object.entries(values).filter(([,v])=>typeof v==='string'&&v.trim()).map(([name,value])=>({name,value:encrypt(value!.trim()),updated_at:new Date().toISOString()}));if(!rows.length)return;const {error}=await db().from('app_secrets').upsert(rows,{onConflict:'name'});if(error)throw error;}
export async function isAuthed(){const token=cookies().get('atf_session')?.value;if(!token||!process.env.ADMIN_PASSWORD)return false;const expected=crypto.createHmac('sha256',process.env.ADMIN_PASSWORD).update('ai-trend-factory-session').digest('hex');return token.length===expected.length&&crypto.timingSafeEqual(Buffer.from(token),Buffer.from(expected));}
export function sessionToken(){return crypto.createHmac('sha256',process.env.ADMIN_PASSWORD||'').update('ai-trend-factory-session').digest('hex');}
export async function requireAuth(){if(!(await isAuthed()))throw new Error('Nicht angemeldet.');}
export async function gemini(prompt:string,keys:Partial<Record<KeyName,string>>){
  const key=keys.GEMINI_API_KEY;
  if(!key)throw new Error('Gemini API-Key fehlt. Bitte unter Einstellungen eintragen.');
  const model='models/gemini-3.5-flash-lite';
  const delays=[0,2000,5000];
  let lastMessage='Unbekannter Gemini-Fehler';
  for(let attempt=0;attempt<delays.length;attempt++){
    if(delays[attempt]) await new Promise(resolve=>setTimeout(resolve,delays[attempt]));
    try{
      const r=await fetch('https://generativelanguage.googleapis.com/v1/interactions',{
        method:'POST',
        headers:{'Content-Type':'application/json','x-goog-api-key':key},
        body:JSON.stringify({model,input:prompt,store:false}),
        cache:'no-store',
      });
      const j=await r.json();
      if(!r.ok){
        lastMessage=j.error?.message||j.message||`Gemini-Anfrage fehlgeschlagen (HTTP ${r.status})`;
        const temporary=r.status===429||r.status===500||r.status===502||r.status===503||r.status===504;
        if(temporary&&attempt<delays.length-1) continue;
        if(r.status===429||r.status===503||r.status===504){
          throw new Error('Gemini ist aktuell überlastet. Die App hat automatisch mehrere Versuche unternommen. Bitte warte kurz und versuche es erneut. Google-Meldung: '+lastMessage);
        }
        throw new Error(lastMessage);
      }
      const output=(j.steps||[])
        .filter((step:any)=>step.type==='model_output')
        .flatMap((step:any)=>step.content||[])
        .filter((part:any)=>part.type==='text'&&typeof part.text==='string')
        .map((part:any)=>part.text).join('\n').trim();
      if(!output)throw new Error('Gemini hat keinen Text zurückgegeben.');
      const cleaned=output.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();
      try{return JSON.parse(cleaned);}catch{
        const start=cleaned.indexOf('{');
        const end=cleaned.lastIndexOf('}');
        if(start>=0&&end>start){try{return JSON.parse(cleaned.slice(start,end+1));}catch{}}
        throw new Error('Gemini-Antwort war kein gültiges JSON: '+cleaned.slice(0,300));
      }
    }catch(e){
      if(e instanceof Error&&e.message.startsWith('Gemini ist aktuell überlastet')) throw e;
      lastMessage=e instanceof Error?e.message:'Unbekannter Gemini-Fehler';
      if(attempt===delays.length-1) throw new Error(lastMessage);
    }
  }
  throw new Error(lastMessage);
}

export function jsonError(e:unknown){return Response.json({error:e instanceof Error?e.message:'Unbekannter Fehler'},{status:400});}
