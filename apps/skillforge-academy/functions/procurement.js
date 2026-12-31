import {catalog,origins,sign,valid} from "../vendor/arbiter-kit/licensing.mjs";
import {reference} from "../vendor/arbiter-kit/supplier.mjs";
export const table="CREATE TABLE IF NOT EXISTS ai_orders (token TEXT PRIMARY KEY, payload TEXT, expires INTEGER NOT NULL)";
export async function processOrder(db,role,body,jwk,now=Date.now(),pin){
 const {op,token,offer,id,binding}=body;
 const drift=role===1&&body.drift===true;
 const base={protocol:"am-policy/1",origin:origins[role],drift};
 if(op==="list")return sign({...base,kind:"rates",items:catalog(role,drift),expires:now+600000},jwk);
 if(!["reserve","release","status"].includes(op)||typeof token!=="string"||!/^[-a-f0-9]{36}$/.test(token))return null;
 const key=await reference(token);
 await db.prepare(table).run();
 await db.prepare("DELETE FROM ai_orders WHERE expires<?").bind(now-86400000).run();
 if(op==="release"){
  await db.prepare("INSERT INTO ai_orders VALUES(?,NULL,?) ON CONFLICT(token) DO UPDATE SET payload=NULL").bind(key,now+600000).run();
  return {released:true};
 }
 if(op==="reserve"){
  if(!await valid(offer,role,"rates",pin)||offer.data.expires<=now||offer.data.drift!==drift||
   typeof binding!=="string"||!/^[a-zA-Z0-9+/]{43}=$/.test(binding))return null;
  const item=catalog(role,drift).find(x=>x.id===id);
  if(!item||!offer.data.items.some(x=>JSON.stringify(x)===JSON.stringify(item)))return null;
  const proof=await sign({...base,kind:"reservation",binding,item,ref:crypto.randomUUID(),expires:now+600000},jwk);
  await db.prepare("INSERT OR IGNORE INTO ai_orders VALUES(?,?,?)").bind(key,JSON.stringify(proof),proof.data.expires).run();
 }
 const row=await db.prepare("SELECT payload,expires FROM ai_orders WHERE token=?").bind(key).first();
 if(!row?.payload||row.expires<=now)return null;
 const saved=JSON.parse(row.payload);
 if(op==="reserve"&&(saved.data.binding!==binding||saved.data.item.id!==id))return null;
 return saved;
}
export async function onRequest({request,env}){
 const origin=request.headers.get("Origin"),role=env.PROVIDER==="orbit"?1:0;
 if(origin&&!["https://arbitermesh-desk.pages.dev",origins[role],"http://127.0.0.1:8080","http://localhost:8080"].includes(origin))return new Response(null,{status:403});
 const headers={"Cache-Control":"no-store","Access-Control-Allow-Origin":origin||origins[role],"Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST,OPTIONS",Vary:"Origin"};
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST"||!request.headers.get("Content-Type")?.startsWith("application/json"))return new Response(null,{status:405,headers});
 try{
  const raw=await request.text();
  if(raw.length>12000)return new Response(null,{status:413,headers});
  const result=await processOrder(env.DB,role,JSON.parse(raw),JSON.parse(env.SIGNING_JWK));
  return Response.json(result||{error:"Missing, changed or expired terms"},{status:result?200:409,headers});
 }catch{return Response.json({error:"Supplier unavailable"},{status:503,headers})}
}