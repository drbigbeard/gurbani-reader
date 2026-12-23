import {useEffect,useRef,useState,type RefObject} from 'react';
const rows=['ੳਅੲਸਹਕਖਗਘਙ','ਚਛਜਝਞਟਠਡਢਣ','ਤਥਦਧਨਪਫਬਭਮ','ਯਰਲਵੜੴ'];
const extra=['ਾਿੀੁੂੇੈੋੌੰ','ਂੱ੍ਆਇਈਉਊਏਐ','ਓਔਸ਼ਖ਼ਗ਼ਜ਼ਫ਼਼ੑ','੦੧੨੩੪੫੬੭੮੯'];
export function GurmukhiKeyboard({input,value,onChange,close}:{input:RefObject<HTMLInputElement|null>;value:string;onChange:(s:string)=>void;close:()=>void}){
 const [large,enlarge]=useState(false);
 const [more,set]=useState(false);
 const live=useRef({value,held:0,fired:false});
 live.current.value=value;
 function edit(key:string){
  const el=input.current;
  let a=el?.selectionStart??value.length;
  const b=el?.selectionEnd??a;
  if(!key&&a===b&&a>0){
    a-=Array.from(live.current.value.slice(0,a)).at(-1)?.length??1;
    if(live.current.value[a]==='਼'&&a>0)a--;
  }
  const now=live.current.value.slice(0,a)+key+live.current.value.slice(b);
  live.current.value=now;
  onChange(now);
  el?.focus({preventScroll:true});
  requestAnimationFrame(()=>el?.setSelectionRange(a+key.length,a+key.length));
 }
 // Delete: one press removes one letter; holding it goes on removing.
 const stop=()=>{window.clearTimeout(live.current.held);window.clearInterval(live.current.held)};
 useEffect(()=>()=>stop(),[]);
 const del={onPointerDown:()=>{live.current.fired=false;stop();live.current.held=window.setTimeout(()=>{live.current.fired=true;edit('');live.current.held=window.setInterval(()=>edit(''),90)},420)},
  onPointerUp:stop,onPointerLeave:stop,onPointerCancel:stop,onClick:()=>{if(!live.current.fired)edit('');live.current.fired=false}};
 return <section className={'gkeys'+(large?' enlarged':'')} aria-label="Gurmukhi keyboard" onMouseDown={e=>e.preventDefault()}>
 <div className="keyboard-tools"><button aria-pressed={large} onClick={()=>enlarge(!large)}>{large?'Standard keys':'Larger keys'}</button>
 <button data-close onClick={()=>{input.current?.blur();close()}}>Hide keys</button></div>
 {(more?extra:rows).map((r,i)=><div key={i} className="gkrow">
 {Array.from(r).map(c=><button key={c} className={c==='ੴ'?'symbol':undefined} lang="pa-Guru" onClick={()=>edit(c)}>{/\p{M}/u.test(c)?'◌'+c:c}</button>)}
 {i===3&&!more&&<><button className="mid" aria-label="Signs and numbers" onClick={()=>set(true)}>◌ਾ ◌ਿ</button><button aria-label="Space" onClick={()=>edit(' ')}>␣</button><button className="mid" aria-label="Delete" {...del}>⌫</button></>}
 </div>)}
 {more&&<div className="gkrow"><button className="wide" onClick={()=>set(false)}>ੳ ਅ</button><button className="wide" onClick={()=>edit(' ')}>Space</button><button className="mid" aria-label="Delete" {...del}>⌫</button></div>}
 </section>
}
