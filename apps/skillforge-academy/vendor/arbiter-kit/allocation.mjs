// Deterministic team contract. All prices are cents. No network or model calls.
export const track="sf-multiagent-pro";
export function policy(managed){
  return managed ? {min:3,max:10,managed:true} : {min:1,max:8,managed:false};
}
export function allocate([own,managed],brief,excluded=[]){
  const {count,minimum,cap,date}=brief;
  if(![count,minimum,cap].every(Number.isSafeInteger)||count<1||count>18||minimum<0||minimum>count||cap<1||!date) throw Error("Invalid team brief");
  const options=[];
  for(let n=0;n<=count;n++){
    const seats=[n,count-n];
    if(seats[1]<minimum||excluded.includes(n))continue;
    let total=0,ok=true;
    for(const [i,q] of [own,managed].entries()){
      const size=seats[i],rule=policy(i===1);
      if(!size)continue;
      const cost=q?.prices?.[size];
      if(!q||q.date!==date||q.managed!==rule.managed||size<rule.min||size>rule.max||
        !Number.isInteger(q.remaining)||size>q.remaining||!Number.isSafeInteger(cost)||cost<1){ok=false;break}
      total+=cost;
    }
    if(ok&&Number.isSafeInteger(total))options.push({seats,total,eligible:total<=cap});
  }
  return options.sort((a,b)=>a.total-b.total||b.seats[1]-a.seats[1]);
}
export function fits(q,rate,size){
  return !!q && q.program==="team-v1" && q.trackId===track && q.seats===size &&
    q.includeSandboxAddon===rate.managed && q.cohortDate===rate.date &&
    q.license==="Apache-2.0" && !q.changed && q.amount===rate.prices[size] &&
    Number.isSafeInteger(q.expires)&&q.expires>Date.now()&&!q.inventoryReleased;
}
