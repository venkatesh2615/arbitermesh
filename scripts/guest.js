// Same-origin publisher-funded router. Never forward browser headers, URLs or keys.
export const MODEL = "gemini-3.5-flash-lite";
const err = (text,status) => new Response(text,{status,headers:{"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"}});
export async function quota(db,ip,now=Date.now()) {
  const day=Math.floor(now/86400000);
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(day+":"+ip));
  const user=btoa(String.fromCharCode(...new Uint8Array(hash)));
  for(const [id,window,limit] of [[user,60000,18],[user,86400000,80],["global",60000,40],["global",86400000,400]]){
    const n=Math.floor(now/window);
    const x=await db.prepare("INSERT INTO guest_limits(bucket,n,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1 WHERE n<? RETURNING n")
      .bind(id+":"+window+":"+n,(n+1)*window,limit).first();
    if(!x)return false;
  }
  await db.prepare("DELETE FROM guest_limits WHERE expires<=?").bind(now).run();
  return true;
}
export async function onRequest({env,request}) {
  const h=request.headers;
  if(request.method!=="POST"||h.get("Origin")!==new URL(request.url).origin||h.has("Authorization")||!h.get("Content-Type")?.startsWith("application/json"))return err("Use the guest chat on this site.",403);
  const db=env.LIMITS;
  if(!env.GUEST_GEMINI||!db||!h.get("CF-Connecting-IP"))return err("Guest offline. Connect a personal key.",503);
  if(!Number(h.get("Content-Length"))||Number(h.get("Content-Length"))>65536)return err("Start a shorter thread.",413);
  const b=await request.json().catch(()=>null);
  if(!Array.isArray(b?.messages)||!b.messages.length||b.messages.length>48||
    b.messages.some(m=>!["system","assistant","tool","user"].includes(m?.role)||(m.content!=null&&typeof m.content!=="string"))||
    (b.tools!=null&&(!Array.isArray(b.tools)||b.tools.length>40||b.tools.some(t=>t?.type!=="function"))))return err("Unsupported guest request.",400);
  let stage="quota";
  try {
    if(!await quota(db,h.get("CF-Connecting-IP")))return err("Guest request limit reached. Try later or use your own API key.",429);
    stage="provider";
    const timeout=new AbortController();
    const timer=setTimeout(()=>timeout.abort(),45000);
    timer.unref?.();
    const invoke=()=>fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",{
      method:"POST",redirect:"manual",signal:timeout.signal,
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+env.GUEST_GEMINI.trim()},
      body:JSON.stringify({model:MODEL,stream:b.stream===true,max_tokens:1536,messages:b.messages,tools:b.tools?.length?b.tools:undefined})
    });
    let r=await invoke();
    // Retry only an explicit temporary rejection before any output or local tool executes.
    if([502,503,504].includes(r.status)){
      await r.body?.cancel();
      await new Promise(resolve=>setTimeout(resolve,850));
      if(!await quota(db,h.get("CF-Connecting-IP")))return err("Guest request limit reached. Try later or connect your key.",429);
      r=await invoke();
    }
    if(!r.ok)return err("Guest model unavailable ("+r.status+"). Retry later or connect a personal key.",r.status===429?429:502);
    return new Response(r.body,{headers:{"Content-Type":b.stream===true?"text/event-stream":"application/json","Cache-Control":"no-store","X-Guest-Model":MODEL}});
  } catch {return err("Guest "+stage+" unavailable. Use the workspace or connect a key.",503);}
}
