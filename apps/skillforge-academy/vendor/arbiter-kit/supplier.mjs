export const pins = {
  "https://skillforge-academy.pages.dev": {
    "kty": "EC",
    "x": "Cz8zJ-0iL-lfC2slGizmXBJ2Lr-0Qnk8OpBQaSW-7wM",
    "y": "S9Se4Y2Scaf88k2DdxcyUSDlJv3r0r1t-UbuGcuUpTs",
    "crv": "P-256"
  },
  "https://arbitermesh-orbit.pages.dev": {
    "kty": "EC",
    "x": "gQ-imbbvH0uh5n-iwuECaCCMD6UVeZW_TH-JRFdBY10",
    "y": "Kq2dJUViRDoNUrltA95DZw0we6vT2B-XtG_-CXWDek8",
    "crv": "P-256"
  }
};
const bytes = x=>new TextEncoder().encode(JSON.stringify(x));
const alg = {name:"ECDSA",hash:"SHA-256"};
const curve = {name:"ECDSA",namedCurve:"P-256"};
const encode = data=>btoa(String.fromCharCode(...new Uint8Array(data)));
export async function reference(id){
  return encode(await crypto.subtle.digest("SHA-256",bytes(id)));
}
export function statement(origin,q,ref) {
  return ["ArbiterMesh/1",origin,ref,q.vendor,q.trackId,q.title,q.seats,q.cohortDate,q.includeSandboxAddon,q.license,q.amount,q.expires,q.hold??null,!!q.inventoryReleased,q.capacity,q.remaining??null,!!q.changed,...(q.program?[q.program,q.owner]:[])];
}
export async function attest(origin,q,jwk){
  const key=await crypto.subtle.importKey("jwk",jwk,curve,false,["sign"]);
  const data=statement(origin,q,await reference(q.id));
  return {data,signature:encode(await crypto.subtle.sign(alg,key,bytes(data)))};
}
export async function verifyPinnedPartner(origin,proof,pin=pins[origin]){
  try {
    if(!pin||proof?.data?.[1]!==origin||proof.data[0]!=="ArbiterMesh/1")return false;
    const key=await crypto.subtle.importKey("jwk",pin,curve,false,["verify"]);
    return await crypto.subtle.verify(alg,key,Uint8Array.from(atob(proof.signature),c=>c.charCodeAt(0)),bytes(proof.data));
  }catch{return false;}
}
export async function validResponse(origin,q,pin){
  return JSON.stringify(statement(origin,q,await reference(q.id)))===JSON.stringify(q.proof?.data)
    && await verifyPinnedPartner(origin,q.proof,pin);
}

// Check agreement between the buyer's saved fields and the supplier's statement.
export async function verifySupplierReceipt(record) {
  const s=record?.settlement, m=record?.mandateSummary, proof=s?.supplierProof;
  const origin=record?.sources?.[0]?.origin;
  if(!m||!s?.partnerHoldRef||!await verifyPinnedPartner(origin,proof))return false;
  const data=proof.data;
  return data[3]===s.vendor && data[4]===m.trackId && data[5]===s.title &&
    data[6]===m.seats && data[7]===m.cohortDate && data[7]===s.cohortDate &&
    data[8]===m.includeSandboxAddon && data[9]===s.license && data[9]===m.license &&
    data[10]===s.settledPriceCents && data[11]===s.quoteExpires &&
    data[12]===s.partnerHoldRef && data[13]===false;
}
