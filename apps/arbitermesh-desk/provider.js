export const key="team-partner-v1";
export function validate(input){
 const url=new URL(input.origin);
 if(url.origin!==input.origin||url.protocol!=="https:"||!url.hostname.includes(".")||
   !/^[a-z0-9.-]+$/.test(url.hostname)||!/[a-z]$/.test(url.hostname)||
   !/^[A-Za-z0-9 .-]{2,45}$/.test(input.name)||![0,1].includes(input.role)||
   input.pin?.kty!=="EC"||input.pin?.crv!=="P-256"||input.pin.d||
   ![input.pin.x,input.pin.y].every(x=>/^[\w-]{43}$/.test(x)))throw Error("Use an HTTPS origin, a public P-256 key and a valid provider name.");
 return input;
}
export function current(){
 try{return validate(JSON.parse(localStorage.getItem(key)))}catch{return null}
}
export async function inspect(origin,pin,role){
 const entry=validate({origin,pin,role,name:"Checking"});
 const res=await fetch(origin+"/agent-manifest.json",{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(9000)});
 if(!res.ok)throw Error("Unable to read manifest.");
 const m=await res.json();
 if(m.exchange?.endpoint!=="/exchange"||m.exchange?.program!=="team-v1"||m.exchange?.managed!==!!role||!m.networks?.length||typeof m.exchange.provider!=="string")throw Error("Manifest does not support this team role.");
 await crypto.subtle.importKey("jwk",pin,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
 return validate({...entry,name:m.exchange.provider});
}