import {verifyProvenanceReceipt} from "../../vendor/arbiter-kit/provenance-receipt.mjs";
import {verifySupplierReceipt} from "../../vendor/arbiter-kit/supplier.mjs";

// Stateless and deliberately separate from supplier inventory lookup.
export async function onRequest({request}){
  const headers={"Cache-Control":"no-store","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(request.method!=="POST")return new Response(null,{status:405,headers});
  if(!request.headers.get("content-type")?.startsWith("application/json"))return new Response(null,{status:415,headers});
  const bytes=Number(request.headers.get("content-length"));
  if(!bytes||bytes>65536)return new Response(null,{status:413,headers});
  try{
    const record=await request.json();
    const buyer=(await verifyProvenanceReceipt(record)).valid;
    const supplier=buyer && await verifySupplierReceipt(record);
    return Response.json({buyer,supplier,valid:buyer&&supplier,scope:"historical terms only"},{headers});
  }catch{return Response.json({valid:false},{status:400,headers});}
}
